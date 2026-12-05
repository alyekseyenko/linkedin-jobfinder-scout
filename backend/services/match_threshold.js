// Minimum CV keyword match % to save/show as "discovered" (override: MIN_MATCH_SCORE in .env)
const MIN_MATCH_SCORE = Math.min(
  100,
  Math.max(0, parseInt(process.env.MIN_MATCH_SCORE || '85', 10) || 85)
);

module.exports = { MIN_MATCH_SCORE };
