import bcrypt from 'bcryptjs';
const pw = process.argv[2];
if (!pw || pw.length < 10) { console.error('Usage: npm run hash -- "your password (10+ chars)"'); process.exit(1); }
console.log(bcrypt.hashSync(pw, 12)); // Copy this hash to a private environment setting; never use the plaintext password in source code.
