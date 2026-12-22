/**
 * defaultConfig.js
 * ---------------------------------------------------------------
 * 게임의 "모든 수치"의 기본값입니다.
 * - 서버를 처음 켤 때 DB가 비어 있으면 이 값으로 채웁니다.
 * - 그 뒤로는 어드민 페이지(/admin)에서 수정하고, DB에 저장된 값을 씁니다.
 * - 여기 숫자를 바꿔도 이미 DB에 저장된 값은 바뀌지 않습니다.
 *   (어드민 페이지 > "기본값으로 초기화"를 누르면 이 파일 값으로 돌아갑니다.)
 *
 * 구조
 *   settings : 단일 수치들 (섹션 > 항목)
 *   tables   : 표 형태 데이터 (등급, 채집물, 삽, 눈덩이 ...) - 행 추가/삭제 가능
 */

const S = (label, value, min, max, step = 1, unit = '', desc = '') => ({ label, value, min, max, step, unit, desc });
const Avatar = require('../public/js/avatar');
const text = (label, value) => ({ label, value, type: 'text' });
const guide = [
  ['move', 'WASD나 방향키로 움직여요. 터치 화면에선 왼쪽 조이스틱을 밀어요.'],
  ['sprint', '움직이며 Shift를 눌러 달려요. 터치는 왼쪽 조이스틱을 바깥까지 밀어요. 달리면 기력이 줄어요.'],
  ['dig', '우리 본부 문을 나가 눈더미를 찾아요. 옆에서 E 키 또는 파기 버튼으로 선물을 캐요.'],
  ['tackle', '열린 눈밭에서 스페이스바나 태클 버튼을 눌러 바라보는 쪽으로 미끄러져요.'],
  ['bag', '도구 막대 오른쪽의 가방을 열어 선물 가격을 확인해요.'],
  ['board', '왼쪽 위 팀원 상태바를 눌러 상황판을 읽고 닫아요.'], ['sell', '노란 상점 버튼을 눌러 방금 캔 선물을 팔아요.'],
  ['buy', '기본 눈덩이 10개를 구매해요.'], ['upgrade', '이동 속도를 한 번 강화해요.'],
  ['deposit', '아래 지갑에서 돈 그림을 누르고 입금해요.'], ['interest', '금고에 이자가 붙었어요! 상점을 닫고 준비완료를 눌러요.'],
  ['withdraw', '금고의 돈 그림을 누르고 출금해요. 팀 금고의 돈은 팀원이 함께 써요.'],
  ['snowman', '팀 눈사람이 남아 있으면 쓰러져도 부활해요. 다 녹으면 부활할 수 없고, 마지막 팀원이 쓰러지면 팀이 탈락해요.'],
  ['attack', '봇을 겨냥해 마우스 왼쪽을 누르거나 오른쪽 조이스틱을 밀어요. 잠시 힘을 모았다 놓으면 더 세고 멀리 날아가요.'],
  ['special', '도구 막대에서 얼음 눈덩이를 골라 던져요. 얼음탄은 연달아 맞힌 상대를 잠깐 얼려요.'],
  ['ultimate', '전투 중 차는 게이지가 가득 차면 강한 궁극기를 던져요. 지금은 연습용으로 채웠어요. Q, 오른쪽 클릭 또는 궁극기 버튼을 써요.'],
  ['loot', '연습 본부의 금고에서 금액을 보고 금고 털기를 눌러요.'], ['carry', '오른쪽 미니맵으로 내 본부를 찾아요. 본부 문을 지나 안으로 들어가면 골드를 받아요.'],
  ['contribution', '개인 기여도는 처치와 피해뿐 아니라 눈사람 회복, 판매, 약탈 배달로도 올라요. 사망하면 감점돼요.'],
  ['teamScore', '팀 점수에는 팀원의 활약과 금고가 반영돼요. 라운드마다 받은 승점을 더해 경기 우승 팀을 가려요.'],
  ['done', '연습을 마쳤어요! 실제 경기에서 친구들과 만나 보세요.']
];
const layout = Object.fromEntries(['desktop', 'touch'].flatMap(device => Object.entries(require('../public/js/hud-layout').pieces).flatMap(([id, [label]]) => {
  const name = `${device === 'touch' ? '터치' : '데스크톱'} · ${label}`;
  return [...['X', 'Y'].map(axis => [`${device}_${id}${axis}`, S(`${name} ${axis}`, -1, -1, 100, 0.001, '%', '-1은 기본 위치. 0~100은 화면에서의 위치.')]), [`${device}_${id}Scale`, S(`${name} 크기`, 100, 60, 160, 1, '%')]];
})));
const looks = Object.fromEntries(Object.entries(Avatar.options).flatMap(([group, names]) => names.slice(1).map((name, j) => [`${group}${j + 1}Level`, S(`${name} · 해금 레벨`, Avatar.unlock(null, group, j + 1), 1, 100)])));
for (const [i, [name, color, level]] of Avatar.titles.entries()) if (i) {
  looks[`title${i}Name`] = text(`칭호 ${i} · 이름`, name);
  looks[`title${i}Color`] = text(`칭호 ${i} · 색 (#RRGGBB 또는 rainbow)`, color);
  looks[`title${i}Level`] = S(`칭호 ${i} · 해금 레벨`, level, 1, 100);
  looks[`title${i}Admin`] = S(`칭호 ${i} · 관리자 전용 (0 아니요 · 1 예)`, i === 10 ? 1 : 0, 0, 1);
}

module.exports = {
  settings: {
    cosmetics: { label: '치장품 · 칭호', items: looks },
    progression: { label: '경험치와 레벨', items: {
      step: S('레벨 표 이후 기준 경험치', 100, 1, 10000000, 1, 'XP'),
      rise: S('레벨 표 이후 레벨마다 늘어나는 경험치', 15, 1, 1000, 1, 'XP')
    } },
    tutorial: { label: '튜토리얼 안내', items: Object.fromEntries(guide.map(([key, value], i) => [key, text(`${i + 1}. ${value.split(' ').slice(0, 3).join(' ')}`, value)])) },
    layout: { label: '경기 화면 배치', items: layout },
    room: {
      label: '방 / 인원',
      items: {
        soloMinPlayers: S('개인전 최소 인원', 2, 2, 8, 1, '명'),
        soloMaxPlayers: S('개인전 최대 인원', 8, 2, 8, 1, '명'),
        teamMinPerTeam: S('팀전 팀당 최소 인원', 2, 1, 4, 1, '명'),
        teamMaxPerTeam: S('팀전 팀당 최대 인원', 4, 1, 4, 1, '명'),
        teamMinCount: S('팀 수 최소', 2, 2, 5, 1, '팀'),
        teamMaxCount: S('팀 수 최대', 5, 2, 5, 1, '팀', '팀 색: 옐로/그린/블루/레드/브라운'),
        maxSpectators: S('방당 최대 관전자', 5, 0, 20, 1, '명'),
        defaultRounds: S('기본 라운드 수', 3, 3, 7, 2, '라운드', '방장이 3/5/7 중 선택'),
        maxRooms: S('서버 전체 최대 방 개수', 20, 1, 100, 1, '개'),
        startCountdownSec: S('게임 시작 카운트다운', 3, 0, 10, 1, '초'),
        reconnectGraceSec: S('게임 중 재접속 대기 시간', 180, 10, 1800, 10, '초', '이 시간 안에 다시 들어오면 "이전 게임에 참가" 가능'),
        lobbyGraceSec: S('대기실 연결 끊김 유예', 20, 0, 300, 5, '초', '새로고침해도 자리가 유지되는 시간'),
        emptyRoomSec: S('빈 방 지우기 대기 시간', 15, 0, 300, 5, '초', '모두 나가거나 모두 연결이 끊기면 이 시간 뒤 방을 지움 (새로고침 대비)')
      }
    },
    phase: {
      label: '라운드 시간',
      items: {
        gatherSec: S('채집 단계 시간', 180, 30, 900, 10, '초'),
        battleSec: S('전투 단계 시간', 150, 30, 900, 10, '초'),
        snowmanSurvival: S('눈사람 생존 승점 (1=켬, 0=끔)', 0, 0, 1, 1, '', '새 오리지널 팀전에만 적용해요. 가장 늦게 녹은 팀(동시라면 단판 생존전 승리 팀)이 1승점을 얻어요.'),
        prepareSec: S('기본 준비 시간', 60, 10, 600, 5, '초'),
        warning: { label: '종료 15초 전 안내', value: '시간이 얼마 남지 않았어요!', type: 'text' },
        battleIntro: { label: '전투 시작 안내', value: '상대 눈사람을 녹여라!', type: 'text' },
        resultAutoSec: S('결과 화면 자동 진행 시간', 60, 5, 600, 5, '초', '방장이 다음 라운드를 누르지 않으면 이 시간 뒤 자동으로 넘어감'),
        finalSec: S('최종 순위 화면 시간', 120, 10, 900, 10, '초', '이 시간이 지나면 모두 대기실로 (방장은 바로 돌아갈 수 있음)'),
      }
    },
    capture: { label: '쟁탈전', items: {
      enabled: S('쟁탈전', 1, 0, 1, 1, '', '끄면 관리자만 새 쟁탈전 방을 만들 수 있어요. 이미 열린 방과 기존 랭킹은 유지돼요.'),
      battleSec: S('쟁탈전 제한 시간', 150, 30, 900, 1, '초'),
      ornamentCount: S('중앙 트리 일반 장식 수', 14, 4, 24, 1, '개', '새로 만든 방부터 적용돼요. 마지막에 떼는 별 1개는 별도이며, 팀 트리 완성에도 같은 일반 장식 수가 필요해요.'),
      pickupKey: S('장식 줍기 키', 0, 0, 3, 1, '', '0 = E, 1 = F, 2 = G, 3 = H. 트리에서 장식 떼기는 E예요.')
    } },
    snowman: {
      label: '눈사람',
      items: {
        hp: S('눈사람 HP', 100, 1, 1000, 1, 'HP'),
        meltTotalPct: S('전투 시간 동안 자연히 녹는 양', 50, 0, 100, 1, '%', '전투 5분 동안 일정하게 녹음'),
        deathMeltPct: S('팀원 사망 시 녹는 양', 5, 0, 100, 1, '%'),
        resetEachRound: S('라운드마다 HP 초기화 (1=예, 0=아니오)', 1, 0, 1, 1)
      }
    },
    player: {
      label: '플레이어',
      items: {
        hp: S('플레이어 체력', 100, 1, 1000, 1, 'HP'),
        healPerSec: S('전투 중 초당 자연 회복', 2, 0, 30, .5, 'HP'),
        healDelaySec: S('피격 후 자연 회복 대기', 4, 0, 30, .5, '초'),
        moveSpeed: S('기본 이동 속도', 80, 10, 400, 1, 'px/초'),
        respawnSec: S('부활 시간', 5, 0, 60, 1, '초'),
        spawnInvulnSec: S('부활 후 무적', 2, 0, 10, 0.5, '초'),
        deathLootDropPct: S('사망 시 전리품 드롭 비율 · 아직 안 쓰임', 50, 0, 100, 1, '%')
      }
    },
    gather: {
      label: '채집',
      items: {
        snowpileCount: S('기본 눈더미 개수', 60, 5, 400, 1, '개', '정식 경기에서는 시작 인원 1명당 3개를 더 배치해요.'),
        snowpileRespawnSec: S('눈더미 재생성 시간', 20, 1, 300, 1, '초'),
        digRangePx: S('눈더미 파기 거리', 22, 8, 64, 1, 'px', '이 거리 안에서만 팔 수 있음 (한 칸 = 16px)'),
        emptyChance: S('꽝 확률', 25, 0, 100, 1, '%', '삽 행운이 높을수록 줄어듦'),
        junkChance: S('쓰레기 확률', 10, 0, 100, 1, '%'),
        weirdChance: S('이상한 아이템 확률', 5, 0, 100, 1, '%'),
        lossMaxPct: S('못 판 물건이 사라질 최대 확률', 30, 0, 100, 1, '%', '채집 시간이 끝날 때 가방 물건 하나마다 0~이 값 사이 확률로 사라짐'),
        tackleDistPx: S('태클 미끄러지는 거리', 48, 8, 200, 1, 'px', '한 칸 = 16px'),
        tackleSlideSec: S('태클 미끄러지는 시간', 0.55, 0.1, 2, 0.05, '초'),
        tackleCooldownSec: S('태클 쿨타임', 4, 0, 30, 0.5, '초'),
        tackleDropPct: S('태클로 떨어지는 가방 수량', 10, 0, 100, 1, '%', '확률이 아닌 수량 비율. 0%가 아니면 최소 1개.'),
        downedSec: S('태클 기절 시간', 4, 0, 30, 0.5, '초'),
        tackleGatherDamage: S('채집 태클 피해 켜기', 1, 0, 1),
        tackleBattleDamage: S('전투 태클 피해 켜기', 1, 0, 1),
        tackleDamage: S('태클 피해량', 12, 0, 100, 1, 'HP'),
        extraChance: S('추가 드롭 기본 확률', 0, 0, 100, 1, '%', '삽 강화 확률을 더해 최대 100%'),
        extraCount: S('발동 시 추가 드롭 수', 1, 0, 12, 1, '개'),
        trapMaxPerPlayer: S('1인당 덫 설치 최대', 3, 0, 20, 1, '개'),
        trapDurationSec: S('덫 유지 시간', 90, 5, 600, 5, '초'),
        trapRadiusPx: S('덫 밟는 판정 크기', 9, 3, 30, 1, 'px')
      }
    },
    stamina: {
      label: '기력 / 달리기',
      items: {
        max: S('총 기력 (기력 막대 최대치)', 100, 10, 1000, 5, '점'),
        runMult: S('달리기 속도', 1.5, 1, 3, 0.05, '배'),
        runCost: S('달릴 때 초당 기력 소모', 16, 0, 200, 1, '점'),
        regenPerSec: S('쉴 때 초당 기력 회복', 18, 0, 200, 1, '점'),
        regenDelaySec: S('회복 시작까지 쉬는 시간', 0.8, 0, 5, 0.1, '초'),
        tackleCost: S('태클 기력 소모', 35, 0, 500, 1, '점')
      }
    },
    visuals: { label: '경기 화면', items: {
      bannerMetric: S('팀 배너 표시 기준', 1, 0, 1, 1, '', '표시 항목과 관계없이 누적 승점이 높은 팀부터 배치해요.'),
      cashStepMs: S('캐시아웃 재생 간격', 66, 28, 260, 1, 'ms'),
      depth: S('배경 피사계 심도', 10, 0, 100, 1, '%'), frost: S('가장자리 성에', 68, 0, 100, 1, '%'), blue: S('동결 파란빛', 22, 0, 100, 1, '%'),
      lowThreshold: S('저체력 기준 (미만)', 10, 0, 100, 1, '%'), red: S('저체력 붉은빛', 42, 0, 100, 1, '%'), dim: S('저체력 어두움', 22, 0, 100, 1, '%'), dead: S('사망 어두움', 58, 0, 100, 1, '%')
    } },
    notices: { label: '전투 알림', items: {
      ammoOn: S('탄약 보충 안내 (0 끄기 · 1 켜기)', 1, 0, 1), ammo: { type: 'text', label: '탄약 보충 문구', value: '눈덩이가 없어요! 삽을 들고 E 또는 파기로 눈을 캐면 기본탄을 보충할 수 있어요.' },
      snowOn: S('눈사람 피해 안내 (0 끄기 · 1 켜기)', 1, 0, 1), snow: { type: 'text', label: '눈사람 피해 문구', desc: '{team}: 이름, {damage}: 피해량, {hp}: 남은 체력', value: '{team} 눈사람 −{damage} HP · 남은 체력 {hp}' },
      ultOn: S('궁극기 충전 안내 (0 끄기 · 1 켜기)', 1, 0, 1), ult: { type: 'text', label: '궁극기 충전 문구', value: '궁극기가 충전됐어요! Q 또는 궁극기 버튼을 누르세요.' },
      frozenOn: S('동결 안내 (0 끄기 · 1 켜기)', 1, 0, 1), frozen: { type: 'text', label: '동결 문구', value: '얼음에 갇혔어요!' }
    } },
    bag: {
      label: '가방',
      items: {
        capacity: S('가방 칸 수 (임시값)', 20, 1, 200, 1, '개', '이만큼 차면 눈더미를 더 팔 수 없음. 가방 버튼 테두리로 찬 정도 표시'),
        lightMax: S('가벼움 기준 (이하)', 5, 0, 100, 1, '무게'),
        normalMax: S('보통 기준 (이하)', 12, 0, 200, 1, '무게'),
        heavyMax: S('무거움 기준 (이하)', 20, 0, 300, 1, '무게', '이를 넘으면 과적'),
        lightSpeed: S('가벼움 속도', 100, 10, 100, 1, '%'),
        normalSpeed: S('보통 속도', 85, 10, 100, 1, '%'),
        heavySpeed: S('무거움 속도', 70, 10, 100, 1, '%'),
        overSpeed: S('과적 속도', 55, 10, 100, 1, '%')
      }
    },
    combat: {
      label: '전투 / 궁극기',
      items: {
        upgradeMultiplier: S('캐릭터 강화 1단계당 위력 배율', 1.1, 1, 3, 0.01, '배', '강화 1단계마다 눈덩이·궁극기 위력에 곱해짐'),
        throwRangePx: S('눈덩이 최대 사거리', 220, 40, 800, 10, 'px', '길게 끌면 여기까지, 한 칸 = 16px'),
        throwMinRangePx: S('눈덩이 최소 사거리', 48, 16, 400, 4, 'px', '짧게 끌면 여기까지'),
        chargeSec: S('눈덩이 완전 충전 시간', 0.27, 0, 1.5, 0.02, '초', '일찍 놓아도 즉시 던져요. 짧게 모으면 사거리와 탄속이 줄어요. 0이면 힘을 모으지 않아도 돼요.'),
        ballSpeedPct: S('눈덩이 날아가는 속도', 60, 20, 200, 5, '%', '표의 속도에 곱함. 낮을수록 보고 피하기 쉬움'),
        nearDamagePx: S('최대 피해 거리 (이 안이면 100%)', 48, 0, 400, 4, 'px', '던진 사람과 맞은 사람 사이 실제 거리'),
        farDamagePx: S('최소 피해 거리 (이 밖이면 최소 피해)', 200, 16, 800, 4, 'px'),
        farDamagePct: S('먼 거리 최소 피해', 50, 0, 100, 5, '%'),
        hitRadiusPx: S('맞는 판정 크기 (임시값)', 8, 2, 30, 1, 'px'),
        hitPushPx: S('피격 넉백 거리', 8, 0, 32, 1, 'px', '눈덩이에 맞으면 공격 방향으로 밀려나요. 0이면 끄고, 궁극기는 1.5배를 적용해요.'),
        hitPushMs: S('피격 넉백 시간', 130, 60, 350, 10, 'ms', '벽·울타리를 통과하지 않아요.'),
        friendlyFire: S('같은 팀끼리 맞기 (1=예, 0=아니오)', 0, 0, 1, 1),
        ultChargeNeeded: S('궁극기 필요 게이지', 100, 10, 1000, 10, '점'),
        ultChargePerSec: S('궁극기 게이지 자연 충전 (임시값)', 1, 0, 50, 0.5, '점/초', '전투 중 살아 있으면 차오름'),
        ultChargePerDamage: S('궁극기 게이지: 준 피해 1당 (임시값)', 1.5, 0, 20, 0.1, '점'),
        ultDamage: S('궁극기: 적 플레이어 피해 (임시값)', 35, 0, 500, 1, 'HP', '강화 배율이 곱해짐'),
        ultStunSec: S('궁극기 동결 시간', 1.5, 0, 10, 0.1, '초'),
        iceWindow: S('얼음탄 연속 피격 제한 시간', 4, 0.5, 15, 0.1, '초'),
        iceFreezeSec: S('얼음탄 동결 시간', 2, 0, 10, 0.1, '초'),
        ultSnowmanHeal: S('궁극기: 우리 눈사람 회복량 (임시값)', 8, 0, 100, 1, 'HP', '최대 HP를 넘지 않음'),
        ultSnowmanDamage: S('궁극기: 상대 눈사람 피해 (임시값)', 8, 0, 100, 1, 'HP', '0이면 상대 눈사람엔 효과 없음'),
        ultHitRadiusPx: S('궁극기 눈덩이 크기(맞는 판정) (임시값)', 14, 4, 40, 1, 'px', '팀원은 통과함'),
        ultSpeed: S('궁극기 날아가는 속도 (임시값)', 200, 50, 800, 10, 'px/초'),
        ultRangePx: S('궁극기 최대 거리 (임시값)', 200, 40, 800, 10, 'px')
      }
    },
    impact: { label: '전투 타격 연출', items: {
      waveSize: S('궁극기 쇼크웨이브 반경', 112, 0, 260, 4, 'px', '0이면 파동을 끄고, 다른 연출은 유지해요.'),
      waveMs: S('궁극기 쇼크웨이브 시간', 460, 140, 1200, 20, 'ms'),
      waveWarp: S('궁극기 화면 굴절 강도', 6, 0, 16, 1, 'px'),
      ultDim: S('궁극기 발사 직후 어둡기', 13, 0, 28, 1, '%'),
      ultShine: S('궁극기 발사 후 반짝임', 13, 0, 24, 1, '%'),
      ultShake: S('궁극기 발사 화면 흔들림', 6, 0, 14, 0.5, 'px'),
      hitFlash: S('명중 시 공격자 화면 흰빛', 15, 0, 24, 1, '%', '내가 맞혔을 때만 표시돼요. 0이면 꺼져요.')
    } },
    shop: {
      label: '상점 / 본부',
      items: {
        doorRangeTiles: S('본부 정문 앞 상점 거리', 3, 1, 10, 1, '칸', '본부 안이나 정문 앞 이 거리 안에서만 상점이 열림'),
        openInGather: S('채집 중에도 상점 열기 (1=예, 0=아니오)', 1, 0, 1, 1, '', '0이면 준비 단계에서만 열림'),
        prepareInHQ: S('준비 단계 시작 시 본부 안으로 이동 (1=예, 0=아니오)', 1, 0, 1, 1)
      }
    },
    river: { label: '강 횡단', items: { stamina: S('초당 기력 소모', 14, 0, 100), hp: S('기력이 없을 때 초당 체력 소모', 8, 0, 100) } },
    boss: { label: '전투 보스', items: {
      chance: S('라운드당 출현 확률', 45, 0, 100, 1, '%'), grinchChance: S('출현 시 그린치 확률', 50, 0, 100, 1, '%'),
      hp: S('참가자 1명당 체력', 320, 1, 100000), gold: S('보스당 골드 보상', 2000, 0, 100000, 10, 'G'),
      attackDamage: S('눈덩이 피해', 16, 0, 100, 1), attackRange: S('공격 사거리', 210, 32, 400, 1, 'px'),
      attackInterval: S('공격 간격', 2.4, 0.8, 15, .1, '초'),
      shotSpeed: S('눈덩이 비행 속도', 350, 180, 700, 5, 'px/초'),
      rageDamage: S('2페이즈 눈덩이 추가 피해', 50, 0, 300, 1, '%'),
      moveSpeed: S('걷는 속도', 43, 15, 110, 1, 'px/초'),
      poise: S('포이즈 · 자세를 버티는 힘', 72, 0, 1000, 1, '점', '눈덩이 피해로 줄어요. 0이면 자세 무너짐을 끕니다. 게임 화면에는 수치를 표시하지 않아요.'),
      poiseResetSec: S('포이즈 회복까지 피격 없는 시간', 2.5, 0.5, 15, .1, '초'),
      staggerSec: S('자세가 무너진 뒤 멈추는 시간', .7, .2, 3, .05, '초', '공격 예고가 취소되고 잠깐 움직이거나 공격하지 못해요.'),
      heal: S('산타 · 아군 눈사람 회복', 25, 0, 100, 1, '%'), buff: S('산타 · 남은 전투 투척 피해 증가', 25, 0, 500, 1, '%')
    } },
    growth: { label: '독립 강화 · 단계당 효과', items: {
      stamina: S('최대 기력', 10, 0, 100, 1, ''),
      move: S('이동 속도 증가', 4, 0, 30, 1, '%'), hp: S('최대 체력 증가', 10, 0, 100), carry: S('운반 힘 증가', 12, 0, 100, 1, '%'),
      throw: S('투척 위력 증가', 10, 0, 100, 1, '%'), bag: S('가방 칸 증가', 3, 0, 100), drop: S('추가 드롭 확률 증가', 10, 0, 100, 1, '%'),
      interest: S('이자 증가', 4, 0, 100, 1, '%p'), security: S('금고 열기 지연', 0.65, 0, 8, .05, '초'),
      stunLevel: S('전기충격 시작 단계', 7, 2, 11, 1, '', '11은 끔'), stun: S('전기충격 기절 시간', 2, 0, 10, .1, '초'),
      carrySlow: S('탈취 운반 감속', 25, 0, 90, 1, '%')
    } },
    vault: {
      label: '팀 금고',
      items: {
        showBalance: S('팀 배너에 금고 잔액 표시 (1=켬)', 1, 0, 1, 1),
        sirenLevel: S('본부 조명·사이렌 시작 단계', 4, 2, 11, 1, '', '11은 끔'),
        intrusionLevel: S('침입 감지 알림 시작 단계', 7, 2, 11, 1, '', '11은 끔'),
        keeperLevel: S('상점지기 자동 방어 단계', 6, 2, 11, 1, '', '보안 2단계부터 미리 고용할 수 있어요. 정예는 기준 +2, 수비대장은 +4 (최대 10). 11은 꺼짐.'),
        alarmDelay: S('약탈 후 경보 지연', 3, 0, 30, .5, '초'),
        alarmDuration: S('화면 중앙 경보·관리자 시험 표시 시간', 6, 1, 30, .5, '초'),
        lootOnHit: S('피격 중에도 금고 열기 계속 (1=켬)', 0, 0, 1, 1, '', '쓰러짐이나 직접 이동은 계속 금고 열기를 중단해요.'),
        sirenVolume: S('사이렌 음량', 100, 0, 150, 5, '%', '실제 약탈과 관리자 시험에 적용해요. 0이면 소리만 꺼져요.'),
        keeperThrowInterval: S('금고지기 투척 간격', 1.25, .25, 6, .05, '초'),
        keeperBallSpeed: S('금고지기 눈덩이 속도', 260, 60, 700, 5, 'px/초'),
        keeperDamage: S('금고지기 눈덩이 위력', 8, 0, 100, 1, 'HP'),
        withdrawDelaySec: S('입출금 지연 시간', 0, 0, 60, 1, '초'),
        lootPct: S('적 금고에서 털 수 있는 비율', 50, 0, 100, 1, '%', '이 한도까지 골라 가져가며 자기 본부에 배달하면 팀 금고에 입금해요.'),
        lootSec: S('금고 털기 상호작용 시간', 5, 0, 60, 0.5, '초', '금고 옆에서 이 시간 동안 가만히 있어야 함. 움직이거나 맞으면 취소'),
        lootAssistPct: S('협동 금고 열기 가속', 50, 0, 200, 5, '%', '같은 팀원이 금고 열기에 합류할 때마다 기본 속도에 더해요. 50%면 두 명이 1.5배 속도로 열어요. 골드는 먼저 연 사람만 담아요.'),
        lootMinGold: S('금고 털기 한도 하한', 100, 0, 100000, 10, 'G', '상대가 가진 골드 안에서만 적용해요. 빈 금고에서는 가져갈 수 없어요.'),
        lootRangePx: S('금고 털기 거리', 30, 8, 80, 1, 'px'),
        lootWindowSec: S('마지막 금고 약탈 시간', 30, 0, 30, 30, '초', '30이면 한 팀만 남았을 때 열고, 0이면 끕니다.'),
        autoDeposit: S('라운드 끝에 남은 골드 자동 저금 (1=예, 0=아니오)', 1, 0, 1, 1, '', '팀전은 팀 금고로'),
        interestPct: S('다음 라운드 시작 때 금고 이자', 30, 0, 300, 1, '%')
      }
    },
    coinflip: {
      label: '뽑기 (동전 앞뒤)',
      items: {
        winChance: S('맞출 확률', 50, 1, 99, 1, '%'),
        multiplier: S('맞출 때마다 곱해지는 배율', 1.5, 1.01, 10, 0.05, '배', '틀리면 0배, 원할 때 멈춤'),
        minBet: S('최소 판돈', 10, 1, 100000, 1, 'G'),
        maxStreak: S('연속 최대 횟수', 10, 1, 30, 1, '번', '이만큼 맞히면 자동으로 받기'),
        couponStake: S('행운 쿠폰 1장의 판돈', 50, 0, 100000, 10, 'G', '쿠폰으로 하면 내 골드를 걸지 않음')
      }
    },
    reward: {
      label: '보상 (자동 입금)',
      items: {
        startGold: S('시작 골드', 0, 0, 100000, 10, 'G'),
        ...Object.fromEntries([50, 120, 180, 240, 300, 360, 420, 480].map((gold, i) => [`support${i + 1}`, S(`${i + 1}위 다음 라운드 지원금 (1인당)`, gold, 0, 100000, 10, 'G')])),
        eliminateRewardTotal: S('팀 탈락시킨 보상 (팀 전체, 인원수 분배)', 200, 0, 100000, 10, 'G', '마지막으로 눈사람을 녹인 팀(사람)이 받음'),
        killReward: S('상대 처치 보상', 50, 0, 100000, 10, 'G', '쓰러뜨린 사람이 받음')
      }
    },
    carry: {
      label: '라운드 사이 이어가기 (1=유지, 0=초기화)',
      items: {
        gold: S('골드 유지', 1, 0, 1, 1),
        vault: S('금고 유지', 1, 0, 1, 1),
        upgrade: S('캐릭터 강화 유지', 1, 0, 1, 1),
        shovel: S('삽 강화 유지', 1, 0, 1, 1),
        bag: S('가방 물건 유지', 0, 0, 1, 1, '', '0이면 팔지 않은 물건은 라운드가 끝날 때 사라짐'),
        ammo: S('특수 눈덩이 유지', 0, 0, 1, 1)
      }
    },
    score: {
      label: '기여도 점수 (MVP · 워스트)',
      items: {
        damage: S('준 피해 1당', 1, 0, 100, 0.1, '점'),
        kill: S('처치 1번', 30, 0, 1000, 1, '점'),
        finalKill: S('파이널 킬 1번 (개인·팀)', 150, 0, 10000, 10, '점'),
        meltPenalty: S('눈사람 완전 손실 (팀 감점)', 200, 0, 10000, 10, '점'),
        snowman: S('눈사람 피해·회복 1당', 3, 0, 100, 0.5, '점'),
        gold: S('이번 라운드 수입 1G당 (약탈·지원금 제외)', 0.1, 0, 10, 0.05, '점'),
        loot: S('약탈 골드를 배달할 때마다', 40, 0, 1000, 1, '점'),
        lootGold: S('배달한 약탈 골드 1G당', 0.3, 0, 10, 0.05, '점'),
        vaultGold: S('팀 금고 잔액 1G당 (팀 점수만)', 0.05, 0, 10, 0.05, '점'),
        death: S('사망 1번 (감점)', 20, 0, 1000, 1, '점')
      }
    },
    ranking: {
      label: '라운드 점수 구간과 승점',
      items: {
        firstMax: S('첫 구간 상한 (시작은 항상 0점)', 100, 0, 10000000, 1, '점'),
        firstPoints: S('첫 구간 승점', 0, 0, 100, 1, '점'),
        secondMax: S('둘째 구간 상한 (첫 상한 다음 점수부터)', 1000, 1, 10000001, 1, '점'),
        secondPoints: S('둘째 구간 승점', 1, 0, 100, 1, '점'),
        lastPoints: S('둘째 구간 상한 초과 시 승점', 2, 0, 100, 1, '점')
      }
    },
    home: { label: '메인 화면 배경', items: {
      blur: S('움직이는 배경 블러', 3, 0, 16, 0.5, 'px', '0이면 선명하게 보여요. 눈과 화면 위 버튼에는 적용하지 않아요.'),
      dim: S('움직이는 배경 어둡기', 14, 0, 65, 1, '%', '눈과 화면 위 버튼에는 적용하지 않아요.')
    } },
    audio: {
      label: '소리',
      items: {
        sfxEnabled: S('효과음 켜기 (1=켬, 0=끔)', 1, 0, 1, 1),
        bgmEnabled: S('배경음악 켜기 (1=켬, 0=끔)', 1, 0, 1, 1),
        defaultVolume: S('처음 볼륨', 60, 0, 100, 5, '%', '각자 화면의 볼륨 버튼으로 바꿀 수 있음')
      }
    }
  },

  tables: {
    levels: {
      label: '레벨별 누적 경험치',
      columns: [{ key: 'level', label: '레벨', type: 'number', min: 1, max: 1000, step: 1 }, { key: 'xp', label: '필요한 누적 경험치', type: 'number', min: 0, max: 1000000000, step: 1 }],
      rows: Array.from({ length: 20 }, (_, i) => ({ level: i + 1, xp: i * 100 + 15 * (i * (i - 1) / 2) }))
    },
    grades: {
      label: '등급',
      columns: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'name', label: '이름', type: 'text' },
        { key: 'color', label: '빛 색', type: 'color' },
        { key: 'glow', label: '빛 세기(0~4)', type: 'number' },
        { key: 'priceMult', label: '가격 배율', type: 'number' },
        { key: 'dropRate', label: '출현 확률(%)', type: 'number' },
        { key: 'lootSec', label: '털기 시간(초, 아직 안 쓰임)', type: 'number' }
      ],
      rows: [
        { id: 'common', name: '일반', color: '#c9d3dd', glow: 0, priceMult: 1, dropRate: 60, lootSec: 0.8 },
        { id: 'rare', name: '희귀', color: '#5fb6ff', glow: 1, priceMult: 3, dropRate: 25, lootSec: 2 },
        { id: 'epic', name: '에픽', color: '#b46cff', glow: 2, priceMult: 9, dropRate: 10, lootSec: 3 },
        { id: 'legend', name: '전설', color: '#ffc83d', glow: 3, priceMult: 30, dropRate: 4, lootSec: 4 },
        { id: 'angel', name: '엔젤', color: '#ff3b3b', glow: 4, priceMult: 100, dropRate: 1, lootSec: 6 }
      ]
    },
    items: {
      label: '채집물',
      columns: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'name', label: '이름', type: 'text' },
        { key: 'basePrice', label: '기본가(G)', type: 'number' },
        { key: 'weight', label: '무게', type: 'number' },
        { key: 'spawnWeight', label: '출현 가중치', type: 'number' },
        { key: 'desc', label: '설명', type: 'text' }
      ],
      rows: [
        { id: 'gingerbread', name: '진저브레드', basePrice: 8, weight: 1, spawnWeight: 20, desc: '가장 흔한 쿠키. 가볍고 싸다.' },
        { id: 'candycane', name: '캔디케인', basePrice: 10, weight: 1, spawnWeight: 18, desc: '빨강·흰 줄무늬 지팡이 사탕.' },
        { id: 'ornament', name: '오너먼트', basePrice: 12, weight: 1, spawnWeight: 16, desc: '트리에 거는 반짝이 공.' },
        { id: 'sock', name: '양말', basePrice: 15, weight: 1, spawnWeight: 14, desc: '선물을 넣는 크리스마스 양말.' },
        { id: 'bell', name: '종', basePrice: 20, weight: 2, spawnWeight: 10, desc: '딸랑딸랑 울리는 금종.' },
        { id: 'wreath', name: '리스', basePrice: 30, weight: 3, spawnWeight: 7, desc: '문에 거는 초록 리스. 부피가 크다.' },
        { id: 'star', name: '별', basePrice: 40, weight: 2, spawnWeight: 6, desc: '트리 꼭대기의 별.' },
        { id: 'snowcrystal', name: '눈송이 결정', basePrice: 50, weight: 1, spawnWeight: 4, desc: '가볍고 비싸다. 털리기 쉽다.' },
        { id: 'rudolphnose', name: '루돌프 코', basePrice: 60, weight: 1, spawnWeight: 3, desc: '빛나는 빨간 코. 가볍고 비싸다.' },
        { id: 'giftbox', name: '선물상자', basePrice: 80, weight: 5, spawnWeight: 2, desc: '가장 비싸지만 무거워서 느려진다.' }
      ]
    },
    junk: {
      label: '꽝 / 쓰레기 / 이상한 아이템',
      columns: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'name', label: '이름', type: 'text' },
        { key: 'kind', label: '종류(empty/junk/weird)', type: 'text' },
        { key: 'price', label: '판매가(G)', type: 'number' },
        { key: 'priceMax', label: '판매가 최대(G, 0=고정)', type: 'number' },
        { key: 'effect', label: '특수효과(coupon=뽑기 쿠폰)', type: 'text' },
        { key: 'weight', label: '무게', type: 'number' },
        { key: 'desc', label: '효과/설명', type: 'text' }
      ],
      rows: [
        { id: 'snow', name: '그냥 눈', kind: 'empty', price: 0, priceMax: 0, effect: '', weight: 0, desc: '꽝! 아무것도 없다.' },
        { id: 'can', name: '찌그러진 깡통', kind: 'junk', price: 1, priceMax: 0, effect: '', weight: 1, desc: '쓰레기. 거의 0G.' },
        { id: 'wetsock', name: '젖은 양말', kind: 'junk', price: 1, priceMax: 0, effect: '', weight: 1, desc: '쓰레기. 냄새가 난다.' },
        { id: 'fakegift', name: '가짜 선물상자', kind: 'weird', price: 0, priceMax: 0, effect: '', weight: 5, desc: '선물상자처럼 생겼지만 0G. 무겁다.' },
        { id: 'frozenfish', name: '얼어붙은 생선', kind: 'weird', price: 120, priceMax: 0, effect: '', weight: 4, desc: '의외의 고가! 무겁다.' },
        { id: 'cursedorn', name: '저주받은 오너먼트', kind: 'weird', price: 5, priceMax: 0, effect: '', weight: 8, desc: '들고 있으면 매우 무거워진다.' },
        { id: 'luckycoupon', name: '행운 쿠폰', kind: 'weird', price: 0, priceMax: 0, effect: 'coupon', weight: 0, desc: '상점 뽑기 1회 무료. 팔 수는 없다.' },
        { id: 'mystkey', name: '수상한 열쇠', kind: 'weird', price: 0, priceMax: 200, effect: '', weight: 1, desc: '팔 때마다 0~200G 사이에서 값이 정해진다.' }
      ]
    },
    shovels: {
      label: '삽 강화 (1~10단계)',
      columns: [
        { key: 'level', label: '단계', type: 'number' },
        { key: 'price', label: '이 단계로 올리는 가격(G)', type: 'number' },
        { key: 'digSec', label: '기본 파는 시간(초)', type: 'number' },
        { key: 'desc', label: '설명', type: 'text' }
      ],
      rows: [
        { level: 1, price: 0, digSec: 2.0, desc: '기본 삽' },
        { level: 2, price: 80, digSec: 1.9, desc: '' },
        { level: 3, price: 140, digSec: 1.8, desc: '' },
        { level: 4, price: 220, digSec: 1.7, desc: '' },
        { level: 5, price: 320, digSec: 1.6, desc: '' },
        { level: 6, price: 450, digSec: 1.5, desc: '' },
        { level: 7, price: 620, digSec: 1.4, desc: '' },
        { level: 8, price: 850, digSec: 1.3, desc: '' },
        { level: 9, price: 1150, digSec: 1.2, desc: '' },
        { level: 10, price: 1600, digSec: 1.1, desc: '엔젤 삽' }
      ]
    },
    enchants: {
      label: '삽 인챈트 (행운·속도 1~10단계)',
      columns: [
        { key: 'level', label: '단계', type: 'number' },
        { key: 'luck', label: '행운 효과(%)', type: 'number' },
        { key: 'speed', label: '속도 효과(파는 시간 -%)', type: 'number' }
      ],
      rows: [
        { level: 1, luck: 0, speed: 0 },
        { level: 2, luck: 6, speed: 5 },
        { level: 3, luck: 12, speed: 10 },
        { level: 4, luck: 18, speed: 14 },
        { level: 5, luck: 24, speed: 18 },
        { level: 6, luck: 30, speed: 22 },
        { level: 7, luck: 36, speed: 26 },
        { level: 8, luck: 42, speed: 30 },
        { level: 9, luck: 50, speed: 34 },
        { level: 10, luck: 90, speed: 50 }
      ]
    },
    snowballs: {
      label: '눈덩이 종류',
      columns: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'name', label: '이름', type: 'text' },
        { key: 'damage', label: '데미지', type: 'number' },
        { key: 'speed', label: '속도(px/초)', type: 'number' },
        { key: 'price', label: '가격(G, 묶음)', type: 'number' },
        { key: 'effectValue', label: '효과량', type: 'number' },
        { key: 'effectSec', label: '효과 시간(초)', type: 'number' },
        { key: 'sound', label: '효과음', type: 'text' },
        { key: 'desc', label: '설명', type: 'text' }
      ],
      rows: [
        { id: 'basic', name: '기본 눈덩이', damage: 10, speed: 260, cooldown: 0.45, price: 60, ammo: 10, effectValue: 0, effectSec: 0, sound: 'crunch', desc: '경기 첫 전투에 30개를 보급해요. 부활해도 남은 수량은 그대로예요.' },
        { id: 'stone', name: '돌멩이 눈덩이', damage: 18, speed: 240, cooldown: 0.7, price: 95, ammo: 10, effectValue: 0, effectSec: 0, sound: 'thud', desc: '단단하고 아프다.' },
        { id: 'ice', name: '서리 눈덩이', damage: 12, speed: 280, cooldown: 0.6, price: 120, ammo: 10, effectValue: 40, effectSec: 2, sound: 'ice', desc: '맞으면 효과량% 감속.' },
        { id: 'firework', name: '폭죽 눈덩이', damage: 14, speed: 230, cooldown: 0.9, price: 180, ammo: 6, effectValue: 40, effectSec: 0, sound: 'pop', desc: '터지며 반경 효과량px 범위 피해.' },
        { id: 'magma', name: '마그마 눈덩이', damage: 8, speed: 240, cooldown: 0.8, price: 220, ammo: 6, effectValue: 3, effectSec: 4, sound: 'fire', desc: '초당 효과량 지속 데미지.' },
        { id: 'frost', name: '얼음 눈덩이', damage: 8, speed: 300, cooldown: 1.0, price: 270, ammo: 5, effectValue: 0, effectSec: 0, sound: 'snowLand', desc: '연속 두 번 맞으면 동결.' }
      ]
    },
    upgrades: {
      label: '캐릭터·가방·금고 강화 가격 (분야별 1~10단계)',
      columns: [
        { key: 'level', label: '단계', type: 'number' },
        { key: 'price', label: '이 단계로 올리는 가격(G)', type: 'number' },
        { key: 'desc', label: '설명', type: 'text' }
      ],
      rows: [
        { level: 1, price: 0, desc: '기본' },
        { level: 2, price: 100, desc: '' },
        { level: 3, price: 180, desc: '' },
        { level: 4, price: 280, desc: '' },
        { level: 5, price: 400, desc: '' },
        { level: 6, price: 560, desc: '' },
        { level: 7, price: 760, desc: '' },
        { level: 8, price: 1000, desc: '' },
        { level: 9, price: 1300, desc: '' },
        { level: 10, price: 1800, desc: '엔젤: 엔젤 링' }
      ]
    },
    consumables: {
      label: '소모품 / 덫 (지금은 덫 2종만 상점에 나옴)',
      columns: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'name', label: '이름', type: 'text' },
        { key: 'price', label: '가격(G)', type: 'number' },
        { key: 'value', label: '효과량', type: 'number' },
        { key: 'sec', label: '시간(초)', type: 'number' },
        { key: 'desc', label: '설명', type: 'text' }
      ],
      rows: [
        { id: 'repair_common', name: '일반 눈사람 수리 키트', price: 100, value: 5, sec: 2, desc: '눈사람 HP +효과량' },
        { id: 'repair_rare', name: '희귀 눈사람 수리 키트', price: 250, value: 12, sec: 2, desc: '눈사람 HP +효과량' },
        { id: 'repair_epic', name: '에픽 눈사람 수리 키트', price: 550, value: 22, sec: 2.5, desc: '눈사람 HP +효과량' },
        { id: 'repair_legend', name: '전설 눈사람 수리 키트', price: 1100, value: 35, sec: 3, desc: '눈사람 HP +효과량' },
        { id: 'repair_angel', name: '엔젤 눈사람 수리 키트', price: 2500, value: 60, sec: 3, desc: '눈사람 HP +효과량' },
        { id: 'cocoa', name: '핫초코 (회복)', price: 60, value: 40, sec: 0, desc: '체력 +효과량' },
        { id: 'sled', name: '썰매 부스트', price: 80, value: 40, sec: 5, desc: '이동 속도 +효과량% (시간)' },
        { id: 'trap_ice', name: '얼음 덫', price: 50, value: 2, sec: 0, desc: '밟은 상대가 넘어져 빈사 (효과량 = 초)' },
        { id: 'trap_hole', name: '눈 구덩이', price: 70, value: 3, sec: 0, desc: '빠진 상대가 못 움직임 (효과량 = 초)' },
        { id: 'trap_mine', name: '눈 지뢰', price: 120, value: 32, sec: 1.1, desc: '밟으면 주변에 눈 폭발 (피해량 / 넘어지는 시간)' }
      ]
    }
  }
};
