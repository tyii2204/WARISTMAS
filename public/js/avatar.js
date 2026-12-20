(function (root) {
  const options = {
    style: ['남성형', '여성형', '극지 탐험가', '꼬마 눈사람', '서리 로봇', '눈밭 여우'],
    hat: ['방울 비니', '귀달이 모자', '산타 모자', '눈꽃 모자', '순록 뿔', '북극 왕관', '자정 중절모', '오로라 후드', '새벽 별모자', '은빛 날개'],
    scarf: ['니트 목도리', '줄무늬 목도리', '목도리 없음', '긴 술 목도리', '포근한 넥워머', '겨울 리본', '서리 크라바트', '오로라 견장', '별빛 숄', '무지개 리본'],
    coat: ['크림 패딩', '숲색 더플', '밤색 파카', '한밤 코트', '꿀빛 양털', '자두빛 벨벳', '빙하 경비복', '불씨 망토', '북극광 로브', '은하 방한복'],
    accessory: ['없음', '포근한 귀마개', '등산 고글', '눈꽃 브로치', '작은 배낭'],
  };
  const titles = [
    ['없음', '#ffffff', 1], ['첫눈 원정대', '#bce8ff', 1], ['눈밭 탐험가', '#84efce', 2], ['선물 수집가', '#ffc86d', 3], ['서리 사냥꾼', '#83d4ff', 4],
    ['금고 도둑', '#ffa295', 5], ['북극 수호자', '#b9b1ff', 6], ['한밤의 산타', '#ff8ba9', 8], ['오로라 기사', '#8dffe5', 10], ['겨울의 전설', 'rainbow', 14], ['눈밭의 운영자', 'rainbow', 1]
  ];
  options.hat.push('별무리 왕관'); options.scarf.push('혜성 목도리'); options.coat.push('별무리 망토');
  options.scarf.push('체크 목도리');
  const levelOf = xp => Math.floor(Math.max(0, Number(xp) || 0) / 100) + 1;
  const accents = ['#e5483f', '#f5c542', '#43b35a', '#3d7ff0', '#9b6be0'];
  function clean(value) {
    return Object.fromEntries(Object.keys(options).map(k => {
      const i = k === 'hat' && value?.hat === 2 && value?.version !== 2 ? 0 : value?.[k];
      return [k, Number.isInteger(i) && i >= 0 && i < options[k].length ? i : 0];
    }).concat([['title', Number.isInteger(value?.title) && value.title >= 0 && value.title < titles.length ? value.title : 0], ['version', 2], ['accent', accents.includes(value?.accent) ? value.accent : accents[0]]]));
  }
  const key = v => v ? [v.style, v.hat, v.scarf, v.coat, v.accessory || 0].join('_') : '';
  const unlock = (cfg, group, i) => cfg?.[`${group}${i}Level`] ?? (group === 'title' ? titles[i]?.[2] || 1 : group === 'style' || group === 'accessory' || group === 'scarf' && i === 11 ? 1 : i === 10 ? 20 : i < 5 ? 1 : (i - 3) * 2);
  const titleOf = (cfg, i) => { const [name, color] = titles[i] || titles[0], c = cfg?.[`title${i}Color`] || color; return { name: cfg?.[`title${i}Name`] || name, color: c === 'rainbow' || /^#[0-9a-f]{6}$/i.test(c) ? c : color }; };
  const lockReason = (cfg, group, i, level, admin = false) => group === 'title' && (cfg?.[`title${i}Admin`] ?? (i === 10)) && !admin ? '관리자 전용' : unlock(cfg, group, i) > level ? `Lv. ${unlock(cfg, group, i)} 필요` : '';
  const allowed = (cfg, outfit, level, admin) => Object.keys(options).concat('title').every(k => !lockReason(cfg, k, outfit[k], level, admin));
  const avatar = { options, accents, clean, key, titles, unlock, titleOf, lockReason, allowed, levelOf };
  if (typeof module === 'object' && module.exports) module.exports = avatar;
  else root.Avatar = avatar;
})(typeof self === 'undefined' ? this : self);
