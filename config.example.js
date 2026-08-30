// Copy to config.js and edit if needed.
// For this local app we use local regions.geojson and mock feed by default.
window.APP_CONFIG = {
  DEFAULT_LANGUAGE: "ru", // "ru" or "en"
  GEOJSON_URL: "regions.geojson",
  FEEDS: ["mock_feed.json"],
  POLL_INTERVAL_MS: 30000,
  REMOVE_ON_RESOLVED: true
};