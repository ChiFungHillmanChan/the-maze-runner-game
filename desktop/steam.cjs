// Only Steam builds load native code. No achievement or account API crosses into the renderer.
function openSteam(appId, load = () => require('steamworks.js')) {
  if (!Number.isInteger(appId) || appId < 1 || appId > 0xffffffff) return null;
  try {
    const client = load().init(appId);
    if (client.utils.getAppId() !== appId) return null;
    const account = String(client.localplayer.getSteamId().steamId64);
    if (/^\d{17}$/.test(account)) return { client, account };
  } catch {
    // No running client or native binding. Standalone play still works.
  }
  return null;
}

// Read the same durable, importable book on launch and after each successful book write.
// Never block progress if a player is offline or an achievement is unavailable.
const achievements = { all: 'END_EVERYONE', nowall: 'END_NO_WALLS', late: 'END_A_WEEK_LATE' };
function syncAchievements(client, raw) {
  if (!client || !raw) return;
  try {
    const book = JSON.parse(raw);
    let changed = false;
    for (const [id, name] of Object.entries(achievements)) {
      const entry = book?.[id];
      if (!Number.isInteger(entry?.firstDay) || entry.firstDay < 1 || entry.firstDay > 1001 ||
          !Number.isInteger(entry.times) || entry.times < 1 || entry.times > 9999) continue;
      if (!client.achievement.isActivated(name) && client.achievement.activate(name)) changed = true;
    }
    if (changed) client.stats.store();
  } catch {
    // Corrupt books are handled by the game's reader. Steam retries on the next launch.
  }
}

module.exports = { openSteam, syncAchievements };
