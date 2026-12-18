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

module.exports = {
  settings: {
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
        lobbyGraceSec: S('대기실 연결 끊김 유예', 20, 0, 300, 5, '초', '새로고침해도 자리가 유지되는 시간')
      }
    },
    phase: {
      label: '라운드 시간',
      items: {
        gatherSec: S('채집 단계 시간', 180, 30, 900, 10, '초'),
        battleSec: S('전투 단계 시간', 300, 30, 900, 10, '초'),
        resultAutoSec: S('결과 화면 자동 진행 시간', 60, 5, 600, 5, '초', '방장이 다음 라운드를 누르지 않으면 이 시간 뒤 자동으로 넘어감'),
        finalSec: S('최종 순위 화면 시간', 120, 10, 900, 10, '초', '이 시간이 지나면 모두 대기실로 (방장은 바로 돌아갈 수 있음)'),
        tiebreakSec: S('단판 승부전 시간', 60, 0, 300, 5, '초', '시간 종료 때 1등 눈사람 HP가 같으면 연장. 먼저 HP 차이가 나는 팀 승리. 0이면 바로 공동 승리')
      }
    },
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
        moveSpeed: S('기본 이동 속도', 80, 10, 400, 1, 'px/초'),
        respawnSec: S('부활 시간', 5, 0, 60, 1, '초'),
        spawnInvulnSec: S('부활 후 무적', 2, 0, 10, 0.5, '초'),
        deathLootDropPct: S('사망 시 전리품 드롭 비율 · 아직 안 쓰임', 50, 0, 100, 1, '%')
      }
    },
    gather: {
      label: '채집',
      items: {
        snowpileCount: S('맵 위 눈더미 개수', 60, 5, 400, 1, '개'),
        snowpileRespawnSec: S('눈더미 재생성 시간', 20, 1, 300, 1, '초'),
        digRangePx: S('눈더미 파기 거리', 22, 8, 64, 1, 'px', '이 거리 안에서만 팔 수 있음 (한 칸 = 16px)'),
        markedRatio: S('아이템 표시 눈더미 비율', 35, 0, 100, 1, '%'),
        hiddenItemChance: S('표시 없는 눈더미에 아이템 있을 확률', 15, 0, 100, 1, '%'),
        emptyChance: S('꽝 확률 (표시 눈더미)', 10, 0, 100, 1, '%'),
        junkChance: S('쓰레기 확률', 10, 0, 100, 1, '%'),
        weirdChance: S('이상한 아이템 확률', 5, 0, 100, 1, '%'),
        transferSec: S('팀원 가방 전달 시간 · 아직 안 쓰임', 5, 0, 60, 0.5, '초'),
        tackleWindupSec: S('태클 준비 동작 · 아직 안 쓰임', 0.5, 0, 3, 0.1, '초', '상대가 피할 수 있는 예고 시간'),
        tackleCooldownSec: S('태클 쿨타임 · 아직 안 쓰임', 4, 0, 30, 0.5, '초'),
        downedSec: S('빈사 상태 지속 · 아직 안 쓰임', 6, 1, 30, 0.5, '초'),
        robberyDropPct: S('빈사 시 가방에서 떨어지는 비율 · 아직 안 쓰임', 30, 0, 100, 1, '%'),
        trapMaxPerPlayer: S('1인당 함정 설치 최대 · 아직 안 쓰임', 3, 0, 20, 1, '개'),
        trapDurationSec: S('함정 유지 시간 · 아직 안 쓰임', 60, 5, 600, 5, '초')
      }
    },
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
        upgradeMultiplier: S('캐릭터 등급업당 위력 배율 (등급 배율)', 1.25, 1, 3, 0.05, '배', '강화 1단계마다 눈덩이·궁극기 위력에 곱해짐'),
        throwRangePx: S('눈덩이 사거리 (임시값)', 220, 40, 800, 10, 'px', '한 칸 = 16px'),
        hitRadiusPx: S('맞는 판정 크기 (임시값)', 8, 2, 30, 1, 'px'),
        friendlyFire: S('같은 팀끼리 맞기 (1=예, 0=아니오)', 0, 0, 1, 1),
        ultChargeNeeded: S('궁극기 필요 게이지', 100, 10, 1000, 10, '점'),
        ultChargePerSec: S('궁극기 게이지 자연 충전 (임시값)', 1, 0, 50, 0.5, '점/초', '전투 중 살아 있으면 차오름'),
        ultChargePerDamage: S('궁극기 게이지: 준 피해 1당 (임시값)', 1.5, 0, 20, 0.1, '점'),
        ultDamage: S('궁극기: 적 플레이어 피해 (임시값)', 35, 0, 500, 1, 'HP', '강화 배율이 곱해짐'),
        ultStunSec: S('궁극기: 적 플레이어 기절 시간 (임시값)', 1.5, 0, 10, 0.1, '초'),
        ultSnowmanHeal: S('궁극기: 우리 눈사람 회복량 (임시값)', 8, 0, 100, 1, 'HP', '최대 HP를 넘지 않음'),
        ultSnowmanDamage: S('궁극기: 상대 눈사람 피해 (임시값)', 8, 0, 100, 1, 'HP', '0이면 상대 눈사람엔 효과 없음'),
        ultHitRadiusPx: S('궁극기 눈덩이 크기(맞는 판정) (임시값)', 14, 4, 40, 1, 'px', '팀원은 통과함'),
        ultSpeed: S('궁극기 날아가는 속도 (임시값)', 200, 50, 800, 10, 'px/초'),
        ultRangePx: S('궁극기 최대 거리 (임시값)', 200, 40, 800, 10, 'px')
      }
    },
    shop: {
      label: '상점 / 본부',
      items: {
        doorRangeTiles: S('본부 정문 앞 상점 거리', 3, 1, 10, 1, '칸', '본부 안이나 정문 앞 이 거리 안에서만 상점이 열림'),
        openInGather: S('채집 중에도 상점 열기 (1=예, 0=아니오)', 1, 0, 1, 1, '', '0이면 준비 단계에서만 열림'),
        prepareInHQ: S('준비 단계 시작 시 본부 안으로 이동 (1=예, 0=아니오)', 1, 0, 1, 1)
      }
    },
    vault: {
      label: '팀 금고',
      items: {
        withdrawDelaySec: S('입출금 지연 시간', 0, 0, 60, 1, '초'),
        lootPct: S('탈락 팀 금고에서 털 수 있는 비율', 50, 0, 100, 1, '%', '탈락시킨 팀이 기지로 직접 가서 가져감, 인원수대로 분배'),
        lootSec: S('금고 털기 상호작용 시간', 5, 0, 60, 0.5, '초', '금고 옆에서 이 시간 동안 가만히 있어야 함. 움직이거나 맞으면 취소'),
        lootMinGold: S('금고 털기 최소 보상', 100, 0, 100000, 10, 'G', '금고가 비어 있어도 이만큼은 받음'),
        lootRangePx: S('금고 털기 거리', 30, 8, 80, 1, 'px'),
        lootWindowSec: S('한 팀만 남았을 때 금고 털 시간', 40, 0, 300, 5, '초', '털 금고가 남아 있으면 전투를 바로 끝내지 않고 이만큼 기다림. 0이면 바로 끝')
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
        winRewardPerPlayer: S('승리 보상 (1인당)', 300, 0, 100000, 10, 'G'),
        loseRewardPerPlayer: S('패배 보상 (1인당)', 100, 0, 100000, 10, 'G'),
        eliminateRewardTotal: S('팀 탈락시킨 보상 (팀 전체, 인원수 분배)', 200, 0, 100000, 10, 'G', '마지막으로 눈사람을 녹인 팀(사람)이 받음')
      }
    },
    carry: {
      label: '라운드 사이 이어가기 (1=유지, 0=초기화)',
      items: {
        gold: S('골드 유지', 1, 0, 1, 1),
        vault: S('금고 유지', 1, 0, 1, 1),
        upgrade: S('캐릭터 강화 유지', 1, 0, 1, 1),
        shovel: S('삽 유지', 1, 0, 1, 1),
        bag: S('가방 물건 유지', 0, 0, 1, 1, '', '0이면 팔지 않은 물건은 라운드가 끝날 때 사라짐'),
        ammo: S('특수 눈덩이 유지', 0, 0, 1, 1)
      }
    },
    ranking: {
      label: '최종 순위 (승점)',
      items: {
        winPoints: S('라운드 승리 승점', 3, 0, 100, 1, '점'),
        drawPoints: S('공동 승리(무승부) 승점', 1, 0, 100, 1, '점'),
        losePoints: S('패배 승점', 0, 0, 100, 1, '점')
      }
    },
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
        { id: 'angel', name: '엔젤', color: '#fff6d6', glow: 4, priceMult: 100, dropRate: 1, lootSec: 6 }
      ]
    },
    items: {
      label: '채집물',
      columns: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'name', label: '이름', type: 'text' },
        { key: 'basePrice', label: '기본가(G)', type: 'number' },
        { key: 'weight', label: '무게 (아직 안 쓰임)', type: 'number' },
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
        { key: 'weight', label: '무게 (아직 안 쓰임)', type: 'number' },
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
      label: '삽',
      columns: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'name', label: '이름', type: 'text' },
        { key: 'grade', label: '등급ID', type: 'text' },
        { key: 'price', label: '가격(G)', type: 'number' },
        { key: 'digSec', label: '파는 시간(초)', type: 'number' },
        { key: 'enchantSlots', label: '인챈트 슬롯', type: 'number' },
        { key: 'desc', label: '설명', type: 'text' }
      ],
      rows: [
        { id: 'shovel_common', name: '일반 삽', grade: 'common', price: 0, digSec: 2.0, enchantSlots: 0, desc: '기본 지급 삽.' },
        { id: 'shovel_rare', name: '희귀 삽', grade: 'rare', price: 150, digSec: 1.6, enchantSlots: 1, desc: '조금 빨리 판다.' },
        { id: 'shovel_epic', name: '에픽 삽', grade: 'epic', price: 450, digSec: 1.25, enchantSlots: 2, desc: '인챈트 2칸.' },
        { id: 'shovel_legend', name: '전설 삽', grade: 'legend', price: 1200, digSec: 0.9, enchantSlots: 3, desc: '황금빛 후광.' },
        { id: 'shovel_angel', name: '엔젤 삽', grade: 'angel', price: 3500, digSec: 0.6, enchantSlots: 4, desc: '천사 고리. 최고 성능.' }
      ]
    },
    enchants: {
      label: '삽 인챈트 · 아직 안 쓰임 (규칙 확정 전)',
      columns: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'name', label: '이름', type: 'text' },
        { key: 'value', label: '효과량', type: 'number' },
        { key: 'price', label: '가격(G)', type: 'number' },
        { key: 'desc', label: '설명', type: 'text' }
      ],
      rows: [
        { id: 'extra', name: '추가 드롭', value: 20, price: 200, desc: '아이템이 하나 더 나올 확률 +효과량%' },
        { id: 'gradeup', name: '등급 업', value: 10, price: 300, desc: '채집물 등급이 한 단계 오를 확률 +효과량%' },
        { id: 'detect', name: '탐지', value: 15, price: 150, desc: '숨은 아이템 눈더미가 보일 확률 +효과량%' },
        { id: 'speed', name: '속도', value: 20, price: 150, desc: '파는 시간 -효과량%' },
        { id: 'strike', name: '타격', value: 1, price: 250, desc: '삽으로 상대를 때려 효과량초 기절' }
      ]
    },
    snowballs: {
      label: '눈덩이 종류',
      columns: [
        { key: 'id', label: 'ID', type: 'text' },
        { key: 'name', label: '이름', type: 'text' },
        { key: 'damage', label: '데미지', type: 'number' },
        { key: 'speed', label: '속도(px/초)', type: 'number' },
        { key: 'cooldown', label: '연사 간격(초)', type: 'number' },
        { key: 'price', label: '가격(G, 묶음)', type: 'number' },
        { key: 'ammo', label: '묶음 개수', type: 'number' },
        { key: 'effectValue', label: '효과량', type: 'number' },
        { key: 'effectSec', label: '효과 시간(초)', type: 'number' },
        { key: 'sound', label: '효과음', type: 'text' },
        { key: 'desc', label: '설명', type: 'text' }
      ],
      rows: [
        { id: 'basic', name: '기본 눈덩이', damage: 10, speed: 260, cooldown: 0.45, price: 0, ammo: 999, effectValue: 0, effectSec: 0, sound: 'crunch', desc: '무한. 사각!' },
        { id: 'stone', name: '돌멩이 눈덩이', damage: 18, speed: 240, cooldown: 0.7, price: 60, ammo: 10, effectValue: 0, effectSec: 0, sound: 'thud', desc: '단단하고 아프다.' },
        { id: 'ice', name: '얼음 눈덩이', damage: 12, speed: 280, cooldown: 0.6, price: 80, ammo: 10, effectValue: 40, effectSec: 2, sound: 'ice', desc: '맞으면 효과량% 감속.' },
        { id: 'firework', name: '폭죽 눈덩이', damage: 14, speed: 230, cooldown: 0.9, price: 120, ammo: 6, effectValue: 40, effectSec: 0, sound: 'pop', desc: '터지며 반경 효과량px 범위 피해.' },
        { id: 'magma', name: '마그마 눈덩이', damage: 8, speed: 240, cooldown: 0.8, price: 150, ammo: 6, effectValue: 3, effectSec: 4, sound: 'fire', desc: '초당 효과량 지속 데미지.' },
        { id: 'electric', name: '전기 눈덩이', damage: 8, speed: 300, cooldown: 1.0, price: 180, ammo: 5, effectValue: 0, effectSec: 0.8, sound: 'zap', desc: '짧은 시간 기절.' }
      ]
    },
    upgrades: {
      label: '캐릭터 강화 (눈덩이 위력)',
      columns: [
        { key: 'level', label: '단계', type: 'number' },
        { key: 'grade', label: '등급ID (빛)', type: 'text' },
        { key: 'price', label: '가격(G)', type: 'number' },
        { key: 'desc', label: '설명', type: 'text' }
      ],
      rows: [
        { level: 1, grade: 'common', price: 0, desc: '기본. 위력 ×1' },
        { level: 2, grade: 'rare', price: 200, desc: '위력 ×1.25, 던지기 모션 변화, 파란 빛' },
        { level: 3, grade: 'epic', price: 500, desc: '위력 ×1.56, 보라 빛' },
        { level: 4, grade: 'legend', price: 1200, desc: '위력 ×1.95, 황금 후광' },
        { level: 5, grade: 'angel', price: 3000, desc: '위력 ×2.44, 천사 고리' }
      ]
    },
    consumables: {
      label: '소모품 / 함정 / 수리 도구 · 아직 안 쓰임 (규칙 확정 전)',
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
        { id: 'trap_ice', name: '얼음 덫', price: 50, value: 2, sec: 0, desc: '밟으면 효과량초 넘어져 빈사' },
        { id: 'trap_hole', name: '눈 구덩이', price: 70, value: 3, sec: 0, desc: '빠지면 효과량초 못 움직임' }
      ]
    }
  }
};
