// 서버 검사: 로비(대기열·매치룸) 로직을 소켓 없이 확인한다. (루트 `npm run check`에서 함께 실행)
import { createLobby } from '../src/lobby.js';

let failed = false;
const fail = (m) => {
  failed = true;
  console.log(`✗ ${m}`);
};
const find = (msgs, to, type) => msgs.find((m) => m.to === to && m.type === type);

try {
  const lobby = createLobby();
  const a = lobby.connect();
  const b = lobby.connect();
  const c = lobby.connect();
  if (a.id === b.id || !find(a.messages, a.id, 'welcome')) throw new Error('접속 시 고유 ID·welcome이 없습니다');

  // 1명: 대기만
  let m = lobby.joinQueue(a.id);
  if (!find(m, a.id, 'queued') || m.some((x) => x.type === 'matchFound')) throw new Error('혼자인데 방이 만들어졌습니다');
  if (lobby.joinQueue(a.id).length) throw new Error('이미 대기 중인데 다시 대기열에 들어갔습니다');
  // 2명: 같은 방, 먼저 온 사람 파랑
  m = lobby.joinQueue(b.id);
  const ma = find(m, a.id, 'matchFound');
  const mb = find(m, b.id, 'matchFound');
  if (!ma || !mb || ma.data.roomId !== mb.data.roomId) throw new Error('두 명이 같은 방에 들어가지 않았습니다');
  if (ma.data.team !== 'blue' || mb.data.team !== 'red' || ma.data.opponent.id !== b.id || mb.data.opponent.id !== a.id) throw new Error('팀·상대 정보가 다릅니다');
  // 3번째: 대기
  m = lobby.joinQueue(c.id);
  if (m.some((x) => x.type === 'matchFound')) throw new Error('세 번째 사람이 혼자 방에 들어갔습니다');
  // 방에 있는 사람은 대기열에 다시 못 들어감
  if (lobby.joinQueue(a.id).length) throw new Error('방에 있는데 대기열에 들어갔습니다');

  // 접속 종료: 상대에게 알림, 방 정리, 남은 사람은 다시 대기 가능
  m = lobby.disconnect(a.id);
  if (!find(m, b.id, 'opponentLeft')) throw new Error('상대가 나갔는데 알림이 없습니다');
  let snap = lobby.snapshot();
  if (snap.rooms.length || snap.players.find((p) => p.id === b.id).status !== 'idle' || snap.players.some((p) => p.id === a.id)) throw new Error('나간 뒤 방·플레이어 정리가 다릅니다');
  // b가 다시 대기 → 대기 중이던 c와 매칭
  m = lobby.joinQueue(b.id);
  const mc = find(m, c.id, 'matchFound');
  if (!mc || mc.data.team !== 'blue' || find(m, b.id, 'matchFound')?.data.team !== 'red') throw new Error('다시 대기한 사람이 기존 대기자와 매칭되지 않았습니다');

  // 방에서 나가기(leaveRoom): 상대에게 알림
  m = lobby.leaveRoom(c.id);
  if (!find(m, b.id, 'opponentLeft') || !find(m, c.id, 'left') || lobby.snapshot().rooms.length) throw new Error('방 나가기 처리가 다릅니다');

  // 대기 중 나가기·접속 종료: 대기열에서 빠진다
  const d = lobby.connect();
  lobby.joinQueue(d.id);
  m = lobby.leaveQueue(d.id);
  if (!find(m, d.id, 'left') || lobby.snapshot().queue.includes(d.id)) throw new Error('대기 취소가 되지 않았습니다');
  lobby.joinQueue(d.id);
  lobby.disconnect(d.id);
  if (lobby.snapshot().queue.includes(d.id)) throw new Error('대기 중 접속이 끊겼는데 대기열에 남았습니다');
  const e = lobby.connect();
  m = lobby.joinQueue(e.id);
  if (m.some((x) => x.type === 'matchFound')) throw new Error('나간 사람과 매칭되었습니다');

  console.log('✓ 로비 (고유 ID, 2명 같은 방·파랑/빨강, 3번째 대기, 접속 종료·방 나가기 시 상대 알림·방 정리, 대기 취소·대기 중 종료)');
} catch (err) {
  fail(`로비: ${err.message}`);
}

if (failed) {
  console.log('\n서버 검사 실패');
  process.exit(1);
}
console.log('서버 검사 통과');
