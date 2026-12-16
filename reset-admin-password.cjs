require('dotenv').config();

const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const { stdin: input, stdout: output } = require('node:process');
const { Pool } = require('pg');

function createPasswordHash(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt:${salt}:${hash}`;
}

async function ask(question) {
    const prompt = readline.createInterface({ input, output });
    try {
        return (await prompt.question(question)).trim();
    } finally {
        prompt.close();
    }
}

function validateCredentials(username, password, confirmation) {
    if (!/^[A-Za-z0-9._-]{3,64}$/.test(username)) {
        throw new Error('Номи корбар бояд 3–64 аломати лотинӣ, рақам, нуқта, хатти поён ё дефис дошта бошад.');
    }
    if (password.length < 12 || password.length > 128) {
        throw new Error('Парол бояд аз 12 то 128 аломат дошта бошад.');
    }
    if (password !== confirmation) {
        throw new Error('Пароли нав ва такрори он мувофиқат намекунанд.');
    }
}

async function run() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
        throw new Error('DATABASE_URL дар .env ё муҳити система ёфт нашуд.');
    }

    const database = new URL(connectionString);
    if (!['localhost', '127.0.0.1', '::1'].includes(database.hostname)) {
        throw new Error('Барои амният reset-и терминалӣ танҳо барои PostgreSQL-и маҳаллӣ иҷозат аст.');
    }

    const pool = new Pool({ connectionString, max: 1 });
    try {
        const existing = await pool.query(
            'SELECT username FROM admin_credentials WHERE singleton_id = 1'
        );
        if (!existing.rowCount) {
            throw new Error('Ҳисоби админ ёфт нашуд. Аввал setup-и админро иҷро кунед.');
        }

        const confirmation = await ask(
            `Пароли админи «${existing.rows[0].username}»-ро reset кунем? Барои идома RESET нависед: `
        );
        if (confirmation !== 'RESET') {
            console.log('Reset бекор карда шуд.');
            return;
        }

        const username = await ask('Номи корбари нави админ: ');
        const newPassword = await ask('Пароли нави админ (12–128 аломат): ');
        const confirmPassword = await ask('Пароли навро такрор кунед: ');
        validateCredentials(username, newPassword, confirmPassword);
        const result = await pool.query(
            `UPDATE admin_credentials
             SET username = $1, password_hash = $2, updated_at = NOW()
             WHERE singleton_id = 1`,
            [username, createPasswordHash(newPassword)]
        );
        if (result.rowCount !== 1) {
            throw new Error('Пароли админ нав карда нашуд.');
        }

        console.log(`Ҳисоби админ нав шуд: ${username}`);
        console.log('Парол дар экран, файл ё базаи маълумот ҳамчун матни оддӣ нигоҳ дошта нашуд.');
        console.log('Барои бекор шудани сессияҳои пешина серверро аз нав оғоз кунед.');
    } finally {
        await pool.end();
    }
}

run().catch(error => {
    console.error('Admin password reset failed:', error.message);
    process.exitCode = 1;
});
