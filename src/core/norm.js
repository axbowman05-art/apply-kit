// Normalize question text so saved answers match only the *same* question.
// Lowercase, drop the required-field "*", drop punctuation except "/", collapse spaces.
const norm = t => String(t || '').toLowerCase().replace(/\*/g, '').replace(/[^\p{L}\p{N}\s/]/gu, '').replace(/\s+/g, ' ').trim();

module.exports = { norm };
