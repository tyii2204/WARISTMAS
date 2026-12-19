(function (root) {
  const options = {
    style: ['남성형', '여성형'],
    hat: ['방울 비니', '귀달이 모자', '모자 없음'],
    scarf: ['니트 목도리', '줄무늬 목도리', '목도리 없음'],
    coat: ['크림 패딩', '숲색 더플', '밤색 파카'],
  };
  const accents = ['#e5483f', '#f5c542', '#43b35a', '#3d7ff0', '#9b6be0'];
  function clean(value) {
    return Object.fromEntries(Object.keys(options).map(k => {
      const i = value?.[k];
      return [k, Number.isInteger(i) && i >= 0 && i < options[k].length ? i : 0];
    }));
  }
  const key = v => v ? `${v.style}${v.hat}${v.scarf}${v.coat}` : '';
  const avatar = { options, accents, clean, key };
  if (typeof module === 'object' && module.exports) module.exports = avatar;
  else root.Avatar = avatar;
})(typeof self === 'undefined' ? this : self);
