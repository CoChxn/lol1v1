// 땅에 깔린 영역 (얼어붙은 건틀릿의 서리: 파랑, 악의의 증오안개: 보라). 우리 팀 것은 파랑, 상대 것은 빨강 테두리. 끝나기 직전에 흐려진다
export function drawZones(ctx, state, myTeam) {
  for (const z of state.zones ?? []) {
    const fade = Math.min(1, z.remaining / 0.4);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.beginPath();
    ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
    ctx.fillStyle = z.kind === 'hatefog' ? 'rgba(150, 60, 190, 0.35)' : 'rgba(150, 215, 255, 0.25)';
    ctx.fill();
    ctx.strokeStyle = z.team === myTeam ? 'rgba(120, 200, 255, 0.9)' : 'rgba(255, 110, 110, 0.9)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
  }
}
