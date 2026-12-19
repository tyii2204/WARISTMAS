# WARISTMAS ❄ 1단계 (뼈대)

크리스마스 눈덩이 전쟁 온라인 웹게임입니다. 1단계에서는 **게임에 들어가기 전까지의 모든 것**과 **어드민 페이지**를 만들었습니다.

## 1단계에 들어간 것
| 기능 | 내용 |
|---|---|
| 메인 화면 | 도트 겨울 마을 배경(눈 내림), 빨강·초록 WARISTMAS 로고, 로그인 / 게임 시작 |
| 계정 | 이름 + 비밀번호로 가입하고 로그인합니다. 비밀번호는 bcrypt 해시로만 저장합니다. |
| 방 목록 | 방 이름, 모드, 인원, 라운드, 방장, 상태, 참가 / 관전(n/5) 버튼 |
| 방 만들기 | 방장이 정합니다: 방 이름, 개인전(2~8명) / 팀전(2~5팀 × 팀당 2~4명), 3/5/7라운드, 채집·전투·전달 시간 |
| 대기실 | 모자 색 랜덤 배정(팀전은 팀 색: 옐로/그린/블루/레드/브라운), 팀 이동, 방장의 팀 섞기, 강퇴, 설정 변경, 준비완료, 채팅, 방장 자동 위임 |
| 게임 흐름 | 채집(시간제) → 준비(시간 제한 없음, 전원 준비완료 시 진행) → 전투(시간제) → 결과 → 다음 라운드. **실제 플레이는 아직 없습니다.** |
| 재접속 | 게임 중 연결이 끊겨도 자리를 유지합니다(기본 180초). 다시 접속하면 "이전 게임에 참가하시겠습니까?"가 뜹니다. 대기실에서 새로고침하면 자동으로 복귀합니다. |
| 관전 | 게임 중인 방을 방 목록에서 관전합니다. 방당 최대 5명입니다. |
| 중복 접속 | 같은 계정으로 다른 기기에서 들어오면 이전 연결이 끊깁니다. |
| 어드민 `/admin` | 모든 수치와 아이템 표(등급, 채집물, 꽝·쓰레기, 삽, 인챈트, 눈덩이, 캐릭터 강화, 소모품)를 수정합니다. 행 추가·삭제, CSV 내보내기·가져오기, 프리셋, 변경 기록과 되돌리기, 기본값 초기화, 계정 관리, 방 강제 종료, 16x16 스프라이트 업로드를 지원합니다. |
| 어드민 테스트 | 게임 화면의 [어드민] 단계 넘기기 버튼 |

수치를 저장하면 **다음에 만들어지는 방부터** 적용됩니다. 진행 중인 게임은 바뀌지 않습니다.

## 실행 방법 (내 컴퓨터)
1. [Node.js](https://nodejs.org) 18 이상(LTS)을 설치합니다.
2. 이 폴더에서 터미널을 열고 아래를 실행합니다.
   ```
   npm install
   ```
3. `.env.example`을 복사해 `.env`로 이름을 바꾸고, `ADMIN_PASSWORD`를 정합니다.
4. 서버를 켭니다.
   ```
   npm start
   ```
5. 브라우저에서 `http://localhost:3000`을 엽니다. 어드민 페이지는 `http://localhost:3000/admin`입니다.
   - 같은 와이파이의 아이패드에서는 `http://(내 컴퓨터 IP):3000`으로 접속합니다.

## 인터넷에 공개하기 (Render 예시)
1. 이 폴더를 GitHub 저장소에 올립니다. `node_modules`, `data`, `.env`는 올리지 않습니다(.gitignore에 들어 있음).
2. render.com에서 New → **Web Service**를 만들고 저장소를 연결합니다.
3. Build Command는 `npm install`, Start Command는 `npm start`로 둡니다.
4. Environment에 `ADMIN_USERNAME`과 `ADMIN_PASSWORD`를 넣습니다.
5. **중요**: 계정과 수치가 저장되는 DB 파일이 지워지지 않게 **Persistent Disk**를 붙이고(예: `/var/data`), 환경변수 `DATA_DIR=/var/data`를 넣습니다. 디스크가 없으면 재배포할 때 계정이 사라집니다. 무료 요금제에는 디스크가 없을 수 있으니 요금을 확인하세요.
   - Railway도 같은 방식입니다(Volume을 붙이고 DATA_DIR 지정).

## Fly.io에 GitHub 자동 배포하기

1. 기존 Fly.io 앱 `waristmas`에 배포할 때는 이미 연결된 `data` 영구 디스크를 그대로 사용합니다. 새 앱을 따로 만들 때만 앱과 도쿄 리전(`nrt`)의 `data` 디스크를 한 개 준비합니다.
   ```sh
   fly apps create <앱이름>
   fly volumes create data --region nrt --size 1 --app <앱이름>
   ```
2. Fly.io 앱의 비밀 설정에 `ADMIN_USERNAME`과 `ADMIN_PASSWORD`를 등록합니다. 기존 운영 계정, 설정, 스프라이트까지 유지하려면 첫 접속을 열기 전에 기존 저장 폴더를 백업하고 새 디스크의 `/data`로 옮깁니다. SQLite는 실행 중인 파일만 그대로 복사하지 말고 일관된 백업을 만들어 복원합니다.
3. `fly tokens create deploy --app <앱이름> --expiry 2160h`로 해당 앱 전용 배포 키를 만듭니다. GitHub 저장소의 **Settings → Secrets and variables → Actions**에서, `Variables`에는 `FLY_APP_NAME`(Fly.io 앱 이름), `Secrets`에는 `FLY_API_TOKEN`(배포 키)을 등록합니다. 키가 만료되기 전에 교체합니다.
4. 배포 설정이 `main`에 들어가면 GitHub Actions가 게임 규칙 테스트를 통과한 변경만 Fly.io에 배포합니다. **Actions → Fly.io deploy → Run workflow**에서 `main`을 골라 다시 실행할 수도 있습니다.

WARISTMAS는 방과 진행 중인 경기를 한 서버의 메모리에 보관하므로 Fly Machine을 한 대만 유지합니다. 배포 중 접속이 잠시 끊기고 진행 중인 방은 사라지지만, 계정·설정·스프라이트는 영구 디스크에 남습니다. Fly.io 배포는 Render나 기존 BAZE 게시 주소를 변경하지 않습니다. [Fly.io 공식 자동 배포 가이드](https://fly.io/docs/launch/continuous-deployment-with-github-actions/)

## 폴더 구조 (파일별 역할)
```
server/
  index.js          서버 시작점, API와 실시간 통신 연결
  auth.js           가입, 로그인, 토큰, 어드민 계정(환경변수)
  db.js             SQLite DB(data/waristmas.db) 테이블
  config.js         수치 읽기/저장/검증, 변경 기록, 프리셋
  defaultConfig.js  ★ 모든 수치의 기본값 (처음 한 번만 DB에 들어감)
  rooms.js          ★ 방, 대기실, 팀 배정, 관전, 재접속, 라운드 흐름
  admin.js          어드민 API, 스프라이트 업로드
public/
  index.html        게임 화면들(메인/방 목록/대기실/게임)
  admin.html        어드민 페이지
  css/style.css     디자인 (색은 맨 위 :root 변수에서 바꿈)
  css/admin.css     어드민 디자인
  js/app.js         화면 흐름, 서버와 통신
  js/scene.js       도트 겨울 마을 배경
  js/pixel.js       16x16 도트 스프라이트 (임시 그림)
  js/admin.js       어드민 페이지 동작
```

## 코딩 없이 바꿀 수 있는 것
- 숫자(시간, 인원, 가격, 확률, HP 등): 어드민 → 수치 / 아이템 표
- 아이템 추가와 삭제, 이름과 설명: 어드민 → 아이템 표 (또는 CSV를 엑셀로 고쳐서 가져오기)
- 그림: 어드민 → 스프라이트 (게임 반영은 2단계부터)

## 다음 단계 예정
- 2단계: 맵(타일, 나무 벽, 풀숲), 캐릭터 이동(WASD/조이스틱), 미니맵, 효과음 기본
- 3단계: 채집(눈더미, 삽, 가방 무게, 태클, 함정, 털기, 전달), 상점, 동전 뽑기, 금고
- 4단계: 전투(눈덩이 6종, 발사 조이스틱, 캐릭터 강화, 궁극기, 경험치), 눈사람, 승패와 보상
- 5단계: 관전 시점(팀원, 자유 시점), 다듬기, 부하 테스트

## 사용한 외부 자원
- 글꼴: Galmuri (SIL Open Font License), CDN으로 불러옵니다.
- 라이브러리: express, socket.io, better-sqlite3, bcryptjs
