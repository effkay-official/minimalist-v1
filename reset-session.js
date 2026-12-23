'use strict';

require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');

const authDirectory = path.resolve(process.env.AUTH_DIRECTORY || './session');
const projectDirectory = path.resolve(__dirname);

if (authDirectory !== projectDirectory && !authDirectory.startsWith(`${projectDirectory}${path.sep}`)) {
  console.error('Refusing to reset a session directory outside the Minimalist project.');
  process.exitCode = 1;
} else {
  fs.rmSync(authDirectory, { recursive: true, force: true });
  fs.mkdirSync(authDirectory, { recursive: true });
  console.log(`Reset WhatsApp session directory: ${authDirectory}`);
  console.log('Run npm start and enter the phone number again.');
}
