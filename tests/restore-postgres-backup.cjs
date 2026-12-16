require('dotenv').config();

const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
    throw new Error('DATABASE_URL is required to verify a PostgreSQL backup.');
}

const sourceDatabaseUrl = new URL(connectionString);
if (!['localhost', '127.0.0.1', '::1'].includes(sourceDatabaseUrl.hostname)) {
    throw new Error('Restore verification is restricted to a PostgreSQL server on this computer.');
}

const backupArgument = process.argv[2];
if (!backupArgument) {
    throw new Error('Pass the path to a backup folder containing database.dump.');
}

const backupDirectory = path.resolve(backupArgument);
const databaseDumpPath = path.join(backupDirectory, 'database.dump');
if (!fs.existsSync(databaseDumpPath)) {
    throw new Error(`Backup dump not found: ${databaseDumpPath}`);
}

const postgresBinDirectory = process.env.PG_BIN_DIR;
const sslEnabled = process.env.NODE_ENV === 'production' || process.env.PG_SSL === 'true';
const testDataDirectory = path.join(
    os.tmpdir(),
    `burger-restore-test-${process.pid}-${randomBytes(4).toString('hex')}`
);

function postgresCommand(name) {
    if (!postgresBinDirectory) return name;
    return path.join(postgresBinDirectory, process.platform === 'win32' ? `${name}.exe` : name);
}

function runCommand(command, args, env) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { env, stdio: 'inherit' });
        child.once('error', reject);
        child.once('close', code => {
            if (code === 0) resolve();
            else reject(new Error(`${path.basename(command)} exited with code ${code}.`));
        });
    });
}

function findAvailablePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            if (!address || typeof address === 'string') {
                server.close();
                reject(new Error('Could not determine a local port for the temporary restore server.'));
                return;
            }
            const { port } = address;
            server.close(error => error ? reject(error) : resolve(port));
        });
    });
}

async function verifyRestore() {
    const port = await findAvailablePort();
    let serverStarted = false;

    try {
        await runCommand(postgresCommand('initdb'), [
            '--no-locale',
            '--encoding=UTF8',
            '--auth=trust',
            '--username=postgres',
            `--pgdata=${testDataDirectory}`
        ], process.env);
        await runCommand(postgresCommand('pg_ctl'), [
            `--pgdata=${testDataDirectory}`,
            `--options=-h 127.0.0.1 -p ${port}`,
            '--wait',
            'start'
        ], process.env);
        serverStarted = true;

        await runCommand(postgresCommand('pg_restore'), [
            '--no-password',
            '--no-owner',
            '--no-privileges',
            '--host=127.0.0.1',
            `--port=${port}`,
            '--username=postgres',
            '--dbname=postgres',
            databaseDumpPath
        ], { ...process.env, PGSSLMODE: 'disable' });

        const restoredPool = new Pool({
            connectionString: `postgres://postgres@127.0.0.1:${port}/postgres`
        });
        try {
            const result = await restoredPool.query(
                "SELECT COUNT(*)::int AS count FROM pg_catalog.pg_tables WHERE schemaname = 'public'"
            );
            if (result.rows[0].count < 1) {
                throw new Error('Restore completed but no public tables were found in the test database.');
            }
            console.log(`Restore verified: ${result.rows[0].count} public tables restored to an isolated temporary PostgreSQL server.`);
        } finally {
            await restoredPool.end();
        }
    } finally {
        if (serverStarted) {
            await runCommand(postgresCommand('pg_ctl'), [
                `--pgdata=${testDataDirectory}`,
                '--wait',
                '--mode=fast',
                'stop'
            ], process.env);
        }
        fs.rmSync(testDataDirectory, { recursive: true, force: true });
        console.log('Temporary restore-test server and files removed.');
    }
}

verifyRestore().catch(error => {
    console.error('PostgreSQL restore verification failed:', error.message);
    process.exitCode = 1;
});
