import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { encryptSecret, decryptSecret } from '../src/services/crypto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const KEK_HEX_RE = /^[0-9a-fA-F]{64}$/;

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    stdout.write(question);

    let input = '';
    const wasRaw = Boolean(stdin.isRaw);

    const cleanup = () => {
      stdin.off('data', onData);
      stdin.off('error', onError);
      if (typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(wasRaw);
      }
      stdin.pause();
    };

    const onError = (err) => {
      cleanup();
      reject(err);
    };

    const onData = (chunk) => {
      const str = chunk.toString('utf8');
      for (const ch of str) {
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\nAborted.\n');
          process.exit(130);
        }
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(input.trim());
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (input.length > 0) {
            input = input.slice(0, -1);
            stdout.write('\b \b');
          }
          continue;
        }
        if (ch >= ' ') {
          input += ch;
          stdout.write('*');
        }
      }
    };

    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
    stdin.on('error', onError);
  });
}

async function readDsn() {
  if (!process.stdin.isTTY) {
    const chunks = [];
    for await (const chunk of process.stdin) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8').trim();
  }

  if (typeof process.stdin.setRawMode === 'function') {
    return promptHidden('Enter Target PostgreSQL Master DSN (input hidden): ');
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question('Enter Target PostgreSQL Master DSN: ');
    return answer.trim();
  } finally {
    rl.close();
  }
}

function validatePostgresDsn(dsn) {
  if (!dsn) {
    throw new Error('DSN cannot be empty.');
  }

  let parsed;
  try {
    parsed = new URL(dsn);
  } catch {
    throw new Error(
      'Invalid PostgreSQL URL. Example: postgresql://pg_master:super_secret_master_password@localhost:5433/payments_db'
    );
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DSN must start with postgres:// or postgresql://');
  }

  if (!parsed.hostname || !parsed.pathname || parsed.pathname === '/') {
    throw new Error('DSN must include a hostname and database name.');
  }
}

async function main() {
  if (process.argv.length > 2) {
    console.error(
      '\n[encrypt-dsn] Security check: do not pass plaintext credentials as CLI arguments (they get saved in shell history).'
    );
    console.error('Run "npm run encrypt-dsn" with no arguments and enter the DSN when prompted.\n');
    process.exit(1);
  }

  const kek = process.env.BROKER_MASTER_KEK;
  if (!kek || !KEK_HEX_RE.test(kek)) {
    console.error('\n[encrypt-dsn] Missing or invalid BROKER_MASTER_KEK in backend/.env.');
    console.error('Generate a 32-byte hex key first:');
    console.error(
      '  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"\n'
    );
    process.exit(1);
  }

  const dsn = await readDsn();
  validatePostgresDsn(dsn);

  const encrypted = encryptSecret(dsn, kek);

  // Self-test round-trip decryption before outputting
  if (decryptSecret(encrypted, kek) !== dsn) {
    throw new Error('Encryption round-trip verification failed.');
  }

  console.log('\nPaste this line into backend/.env:\n');
  console.log(`TARGET_DB_ENCRYPTED_DSN=${encrypted}\n`);
}

main().catch((err) => {
  console.error(`\n[encrypt-dsn] Error: ${err.message}\n`);
  process.exit(1);
});