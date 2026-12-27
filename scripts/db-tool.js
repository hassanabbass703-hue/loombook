// Usage: node scripts/db-tool.js backup | verify <file> | restore <file>
import { resolve } from 'node:path';
import { loadConfig } from '../server/config/index.js';
import { createBackup, restoreBackup, verifyDatabaseFile } from '../server/services/backupService.js';

const [command, file] = process.argv.slice(2);
const config = loadConfig();

try {
  if (command === 'backup') {
    console.log('Backup created:', await createBackup(config.databaseFile, config.backupDir));
  } else if (command === 'verify' && file) {
    verifyDatabaseFile(resolve(file));
    console.log('Backup is valid.');
  } else if (command === 'restore' && file) {
    console.log('Make sure the server is STOPPED before restoring.');
    const previous = restoreBackup(resolve(file), config.databaseFile);
    console.log('Restored.', previous ? `Previous database kept at ${previous}` : '');
  } else {
    console.log('Usage: node scripts/db-tool.js backup | verify <file> | restore <file>');
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
