require('dotenv').config();

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
    throw new Error('DATABASE_URL is required to create a PostgreSQL backup.');
}

const databaseUrl = new URL(connectionString);
const databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\/+/, ''));
const databaseUser = decodeURIComponent(databaseUrl.username);
const databasePassword = decodeURIComponent(databaseUrl.password);
if (!databaseName || !databaseUser || !databasePassword) {
    throw new Error('DATABASE_URL must include a database name, username, and password.');
}

const backupDirectory = path.resolve(__dirname, process.env.BACKUP_DIR || 'backups');
const postgresBinDirectory = process.env.PG_BIN_DIR;
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupName = `burger-${timestamp}`;
const backupPath = path.join(backupDirectory, backupName);
const temporaryBackupPath = path.join(backupDirectory, `${backupName}.tmp`);
const databaseDumpPath = path.join(temporaryBackupPath, 'database.dump');
const sslEnabled = process.env.NODE_ENV === 'production' || process.env.PG_SSL === 'true';
const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS || 30);
if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    throw new Error('BACKUP_RETENTION_DAYS must be an integer between 1 and 3650.');
}

function postgresCommand(name) {
    if (!postgresBinDirectory) return name;
    return path.join(postgresBinDirectory, process.platform === 'win32' ? `${name}.exe` : name);
}

function runCommand(command, args, env, stdio = 'inherit') {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { env, stdio });
        child.once('error', reject);
        child.once('close', code => resolve(code));
    });
}

async function runPgDump() {
    fs.mkdirSync(backupDirectory, { recursive: true });
    fs.mkdirSync(temporaryBackupPath);

    const commandEnv = {
        ...process.env,
        PGPASSWORD: databasePassword,
        PGSSLMODE: sslEnabled ? 'verify-full' : 'disable'
    };
    const exitCode = await runCommand(postgresCommand('pg_dump'), [
        '--no-password',
        '--format=custom',
        `--file=${databaseDumpPath}`,
        `--host=${databaseUrl.hostname}`,
        `--port=${databaseUrl.port || '5432'}`,
        `--username=${databaseUser}`,
        `--dbname=${databaseName}`
    ], commandEnv);

    if (exitCode !== 0) {
        throw new Error(`pg_dump exited with code ${exitCode}.`);
    }

    const verifyCode = await runCommand(
        postgresCommand('pg_restore'),
        ['--list', databaseDumpPath],
        commandEnv,
        ['ignore', 'ignore', 'inherit']
    );
    if (verifyCode !== 0) {
        throw new Error(`pg_restore verification exited with code ${verifyCode}.`);
    }

    const mediaDirectory = path.resolve(
        __dirname,
        process.env.ADVERTISEMENT_MEDIA_DIR || path.join('uploads', 'advertisements')
    );
    if (fs.existsSync(mediaDirectory)) {
        if (!fs.statSync(mediaDirectory).isDirectory()) {
            throw new Error(`Advertisement media path is not a directory: ${mediaDirectory}`);
        }
        fs.cpSync(mediaDirectory, path.join(temporaryBackupPath, 'advertisement-media'), {
            recursive: true,
            errorOnExist: true
        });
    }

    fs.renameSync(temporaryBackupPath, backupPath);
    const retentionCutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    for (const entry of fs.readdirSync(backupDirectory, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^burger-\d{4}-\d{2}-\d{2}T.*Z$/.test(entry.name)) continue;

        const oldBackupPath = path.join(backupDirectory, entry.name);
        if (fs.statSync(oldBackupPath).mtimeMs < retentionCutoff) {
            fs.rmSync(oldBackupPath, { recursive: true, force: true });
        }
    }

    console.log(`PostgreSQL backup created: ${backupPath}`);
}

runPgDump().catch(error => {
    fs.rmSync(temporaryBackupPath, { recursive: true, force: true });
    console.error('PostgreSQL backup failed:', error.message);
    process.exitCode = 1;
});
