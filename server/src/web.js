// 배포용 웹 (7-1): 빌드된 클라이언트(client/dist)를 함께 보내고, 다른 사이트에서의 소켓 접속을 막는다.
// 개발용 서버(npm run dev)에서는 쓰지 않는다 (화면은 Vite가 보낸다).
import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

export const CLIENT_DIST = fileURLToPath(new URL('../../client/dist', import.meta.url));

/**
 * 소켓 접속을 받아도 되는 곳인지: 게임 주소와 같은 사이트에서 온 접속만 받는다.
 * 브라우저는 같은 사이트의 일부 요청에 origin을 붙이지 않으므로, origin이 없으면 받는다.
 * @param {object} headers  요청 헤더
 * @param {string} [publicUrl]  배포 주소 (Render가 RENDER_EXTERNAL_URL로 알려 준다)
 */
export function originAllowed(headers, publicUrl) {
  if (!headers?.origin) return true;
  try {
    const { host } = new URL(headers.origin);
    return host === headers.host || (!!publicUrl && host === new URL(publicUrl).host);
  } catch {
    return false; // 'null' 등 주소가 아닌 값
  }
}

/** 빌드된 클라이언트 보내기. 빌드가 없으면 false */
export function serveClient(app, dir = CLIENT_DIST) {
  if (!existsSync(join(dir, 'index.html'))) return false;
  const assets = join(dir, 'assets') + sep;
  app.use(
    express.static(dir, {
      // assets/ 파일은 내용이 바뀌면 이름도 바뀌므로 오래 저장하고, 나머지(index.html 등)는 매번 새 버전인지 확인한다
      setHeaders: (res, path) => res.setHeader('Cache-Control', path.startsWith(assets) ? 'public, max-age=31536000, immutable' : 'no-cache'),
    }),
  );
  return true;
}
