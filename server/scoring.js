const Eco = require('./economy');

const fields = ['kill', 'finalKill', 'death', 'damage', 'snowman', 'melt', 'loot', 'earned', 'vault'];
const weight = (w, k) => Number(w[k]) || 0;
const settingFor = { melt: 'meltPenalty', earned: 'gold', vault: 'vaultGold' };
const enabledFields = (w = {}, mode) => fields.filter(k => !(mode === 'solo' && (k === 'melt' || k === 'vault')) && (weight(w, settingFor[k] || k) !== 0 || (k === 'loot' && weight(w, 'lootGold') !== 0)));
const income = (s, includeLoot = false) => ['sold', 'reward', 'killGold', 'flipProfit', 'interest', ...(includeLoot ? ['loot'] : [])].reduce((n, k) => n + (s[k] || 0), 0);
function contribution(stats, w = {}) {
  return {
    kill: stats.kills * weight(w, 'kill'), death: -stats.deaths * weight(w, 'death'),
    finalKill: (stats.finalKills || 0) * weight(w, 'finalKill'),
    damage: stats.dmg * weight(w, 'damage'), snowman: (stats.smDmg + stats.smHeal) * weight(w, 'snowman'),
    loot: stats.lootN * weight(w, 'loot') + stats.loot * weight(w, 'lootGold'),
    earned: income(stats) * weight(w, 'gold')
  };
}
const totalOf = parts => Math.round(Object.values(parts).reduce((sum, n) => sum + n, 0));

function sides(room) {
  const g = room.game, w = room.cfg.score || {}, parts = Object.fromEntries(g.world.bases.map(b => [b.id, Object.fromEntries(fields.map(k => [k, 0]))]));
  const team = room.settings.mode === 'team';
  const earned = {};
  const playerSides = new Map(Object.entries(g.sideOfLeft || {}));
  for (const [uid, p] of room.players) playerSides.set(String(uid), room.settings.mode === 'team' ? p.team : 'p' + uid);
  const teamSize = {};
  for (const id of playerSides.values()) teamSize[id] = (teamSize[id] || 0) + 1;
  for (const [uid, stats] of g.rstats || []) {
    const side = playerSides.get(String(uid));
    if (parts[side]) {
      earned[side] = (earned[side] || 0) + income(stats, true);
      for (const [k, v] of Object.entries(contribution(stats, w))) parts[side][k] += v;
    }
  }
  return g.world.bases.map(b => {
    const v = g.vaults?.[b.id], balance = Math.max(0, (v?.gold || 0) - (v?.pending || 0));
    const all = parts[b.id]; all.vault = team ? balance * weight(w, 'vaultGold') : 0;
    all.earned /= teamSize[b.id] || 1;
    all.melt = team && g.snowmen?.[b.id] === 0 ? -weight(w, 'meltPenalty') : 0;
    const breakdown = Object.fromEntries(Object.entries(all).map(([k, n]) => [k, Math.round(n)]));
    if (!team) {
      // The displayed categories must sum to the same rounded contribution as the player record.
      const largest = fields.reduce((a, k) => Math.abs(all[k]) > Math.abs(all[a]) ? k : a);
      breakdown[largest] += totalOf(all) - totalOf(breakdown);
    }
    return { id: b.id, score: totalOf(breakdown), breakdown, balance, earned: earned[b.id] || 0,
      vaultStatus: g.phase !== 'battle' ? 'safe' : g.lootable?.[b.id]?.outstanding ? 'carried' : g.lootable?.[b.id]?.looted ? 'looted' : g.lootable?.[b.id]?.by != null ? 'opening' : 'safe' };
  });
}

const victoryStep = mode => mode === 'solo' ? 250 : 1000;
const victoryPoints = (score, mode) => Math.max(0, Math.floor(score / victoryStep(mode)));

function giveSupport(room) {
  const g = room.game, rows = g.results?.at(-1)?.ranking || [];
  if (!rows.length || g.supportPaidRound === g.round) return;
  g.supportPaidRound = g.round;
  for (const p of room.players.values()) {
    const side = room.settings.mode === 'team' ? p.team : 'p' + p.userId;
    const amount = rows.find(r => r.id === side)?.support || 0;
    if (amount) { Eco.credit(Eco.invOf(room, p.userId), amount); Eco.addStat(room, p.userId, 'support', amount); }
  }
}

module.exports = { sides, victoryStep, victoryPoints, giveSupport, contribution, totalOf, income, enabledFields };
