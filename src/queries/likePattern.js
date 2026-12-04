const containsPattern = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

module.exports = { containsPattern };
