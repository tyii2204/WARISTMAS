(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HudLayout = factory();
})(this, function () {
  const pieces = {
    top: ['시간·골드', '.hud-top'], team: ['메뉴·팀원·감정표현', '#hud-left'], snow: ['팀 배너', '#hud-snow'], map: ['미니맵', '#map-stack'], boss: ['보스 체력', '#boss-hud'],
    feed: ['전투 기록', '#kill-feed'], notice: ['전투 알림', '#battle-notices'], damage: ['눈사람 피해', '#snow-damage'],
    chat: ['채팅', '.game-chat'], toolbar: ['도구 막대', '#hud-toolbar'], action: ['행동 버튼 기본 묶음', '#hud-act'],
    dig: ['파기·열기', '#btn-act'], tackle: ['태클', '#btn-tackle'], trap: ['덫 설치', '#btn-trap'], ult: ['궁극기', '#btn-ult'],
    pickup: ['줍기', '#btn-pickup'], gatherShop: ['채집 상점', '#btn-gather-shop'], battleShop: ['전투 상점', '#btn-battle-shop'],
    hp: ['내 체력', '#me-hp'], stamina: ['기력', '#me-sta'], moveStick: ['이동 조이스틱', '#joystick'], aimStick: ['조준 조이스틱', '#aimstick']
  };
  const independent = new Set(['dig', 'tackle', 'trap', 'ult', 'pickup', 'gatherShop']);
  function place(el, x, y, size) {
    if (!el) return;
    const factor = size >= 60 && size <= 160 ? size / 100 : 1;
    el.classList.toggle('layout-x', x >= 0); el.classList.toggle('layout-y', y >= 0);
    el.style.setProperty('--layout-x', `${x}%`); el.style.setProperty('--layout-y', `${y}%`);
    el.style.setProperty('--layout-shift-x', `${-x * factor}%`); el.style.setProperty('--layout-shift-y', `${-y * factor}%`);
    el.style.setProperty('--layout-scale', factor === 1 ? 'none' : factor);
  }
  return { pieces, independent, place };
});
