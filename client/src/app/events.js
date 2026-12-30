// 게임 이벤트 → 화면 효과 (피해 숫자, 처치 알림, 배너, 카메라 이동 등)
import { game, parts, devLog } from './state.js';

/** 이벤트 → 화면 효과 (연습·온라인 공통) */
export function handleEvents(events) {
  if (devLog) for (const ev of events) if (devLog.events.length < 5000) devLog.events.push(ev);
  const unit = (id) => game.state.players[id] ?? game.state.turrets?.[id] ?? game.state.minions?.[id] ?? game.prevState.minions?.[id];
  const isChampion = (id) => !!game.state.players[id];
  for (const ev of events) {
    const target = unit(ev.targetId);
    // 챔피언이 끼지 않은 피해(미니언끼리, 포탑 ↔ 미니언)는 숫자를 띄우지 않는다 (너무 많아서)
    if (ev.type === 'damage' && !isChampion(ev.targetId) && !isChampion(ev.sourceId)) continue;
    if (ev.type === 'damage' && target) {
      parts.renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 40 });
    }
    if (ev.type === 'itemFx') parts.renderer.itemFx.add(ev);
    if (ev.type === 'spellBlocked' && target) parts.renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 40 });
    if (ev.type === 'manaRestore' && target && ev.amount > 0) {
      parts.renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 40 });
    }
    if (ev.type === 'heal' && target && ev.amount >= 1) {
      parts.renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 40 });
    }
    // 내 골드(막타한 미니언 자리)·레벨업
    if (ev.type === 'gold' && ev.targetId === game.myId) parts.renderer.damageNumbers.add(ev, { x: ev.x, y: ev.y + (ev.plate ? 10 : -50) });
    if (ev.type === 'plateBroken') parts.renderer.plateEffects.add(ev); // 포탑 방패 깨짐
    if (ev.type === 'levelUp' && target) parts.renderer.damageNumbers.add(ev, { x: target.x, y: target.y - target.gameplayRadius - 60 });
    // 챔피언 처치·포탑 파괴: 오른쪽 위 처치 알림 (UI-2), 내가 처치했거나 처치당했으면 가운데에도 크게
    parts.renderer.killFeed.add(ev, game.state);
    if (ev.type === 'championKill') {
      if (ev.killerId === game.myId) parts.renderer.banner.show('적을 처치했습니다!', '#ffd84a');
      else if (ev.victimId === game.myId) parts.renderer.banner.show(ev.killerId ? '처치당했습니다' : '처형당했습니다', '#ff8080');
    }
    if (ev.type === 'turretDestroyed') {
      const t = game.state.turrets?.[ev.turretId];
      const mine = t && t.team === game.state.players[game.myId]?.team;
      parts.renderer.banner.show(`${t?.team === 'blue' ? '파랑' : '빨강'} 포탑 파괴!`, mine ? '#ff8080' : '#9fd0ff');
    }
    // 내가 부활하면 카메라를 내 캐릭터로 (자유 카메라 모드여도)
    if (ev.type === 'respawn' && ev.targetId === game.myId) parts.cameraControl.snapToPlayer();
    if (ev.type === 'flash') parts.renderer.flashEffects.add(ev);
    // 귀환 도착: 시작 지점에 빛, 내가 도착했으면 카메라를 내 캐릭터로 (자유 카메라 모드여도)
    if (ev.type === 'recallDone') {
      parts.renderer.recallArrivals.add(ev, game.state.players[ev.targetId]?.team);
      if (ev.targetId === game.myId) parts.cameraControl.snapToPlayer();
    }
    parts.renderer.combatLog.add(ev, game.state);
  }
}
