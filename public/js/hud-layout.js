(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HudLayout = factory();
})(this, function () {
  const pieces = {
    top: ['시간·골드', '.hud-top'], team: ['팀원·감정표현', '#hud-left'], snow: ['팀 배너', '#hud-snow'], map: ['미니맵', '#map-stack'],
    feed: ['전투 기록', '#kill-feed'], notice: ['전투 알림', '#battle-notices'], damage: ['눈사람 피해', '#snow-damage'],
    chat: ['채팅', '.game-chat'], toolbar: ['도구 막대', '#hud-toolbar'], action: ['행동 버튼', '#hud-act'], hp: ['내 체력', '#me-hp'], stamina: ['기력', '#me-sta']
  };
  function place(el, x, y) {
    el.classList.toggle('layout-x', x >= 0); el.classList.toggle('layout-y', y >= 0);
    el.style.setProperty('--layout-x', `${x}%`); el.style.setProperty('--layout-y', `${y}%`);
  }
  return { pieces, place };
});
