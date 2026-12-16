// Loads the .env file. Import this FIRST in server.js and seed.js.
//
// With ES modules, every `import` is loaded before any other code runs, so settings
// like MAX_FILE_SIZE_MB must already be in process.env when the other files are loaded.
// Importing this file first guarantees that.
import dotenv from 'dotenv';

dotenv.config({ quiet: true });
