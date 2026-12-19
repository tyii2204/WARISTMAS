(function (root) {
  const options = {
    style: ['남성형', '여성형'],
    hat: ['방울 비니', '귀달이 모자', '산타 모자', '눈꽃 모자'],
    scarf: ['니트 목도리', '줄무늬 목도리', '목도리 없음', '긴 술 목도리', '포근한 넥워머'],
    coat: ['크림 패딩', '숲색 더플', '밤색 파카', '한밤 코트', '꿀빛 양털'],
  };
  const accents = ['#e5483f', '#f5c542', '#43b35a', '#3d7ff0', '#9b6be0'];
  function clean(value) {
    return Object.fromEntries(Object.keys(options).map(k => {
      const i = k === 'hat' && value?.hat === 2 && value?.version !== 2 ? 0 : value?.[k];
      return [k, Number.isInteger(i) && i >= 0 && i < options[k].length ? i : 0];
    }));
  }
  const key = v => v ? `${v.style}${v.hat}${v.scarf}${v.coat}` : '';
  const avatar = { options, accents, clean, key };
  if (typeof module === 'object' && module.exports) module.exports = avatar;
  else root.Avatar = avatar;
})(typeof self === 'undefined' ? this : self);
