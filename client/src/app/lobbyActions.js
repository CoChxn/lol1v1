// 시작 화면·방 목록·대기 화면의 버튼 동작 (createLobbyUI에 넘긴다)
import { loadNickname } from '../net/connection.js';
import { game, parts } from './state.js';
import { startPractice } from './practice.js';
import { leaveToMenu } from './result.js';

export const lobbyActions = {
  // 닉네임 (5-1)
  getNickname: loadNickname,
  onNameChange(name) {
    parts.connection.setName(name);
  },
  onPractice: startPractice,
  onMenu: () => leaveToMenu(),
  onOnline() {
    if (!parts.connection.isConnected()) return;
    game.mode = 'online';
    parts.connection.joinQueue();
    parts.lobbyUI.showWaiting();
  },
  // 방 목록 (4-6)
  onRoomList() {
    if (!parts.connection.isConnected()) return;
    game.mode = 'online';
    parts.lobbyUI.showRoomList();
    parts.connection.listRooms();
  },
  onBack() {
    game.mode = 'menu';
    parts.lobbyUI.showMenu();
  },
  onCreateRoom(name, password, rule) {
    parts.connection.createRoom(name, password, rule);
  },
  onJoinRoom(roomId, password) {
    parts.connection.joinRoom(roomId, password);
  },
  onCloseRoom() {
    parts.connection.closeRoom();
    parts.lobbyUI.showRoomList();
    parts.connection.listRooms();
  },
  onCancelQueue() {
    parts.connection.leaveQueue();
    game.mode = 'menu';
    parts.lobbyUI.showMenu();
  },
  onLeaveRoom() {
    parts.connection.leaveRoom();
    game.mode = 'menu';
    parts.lobbyUI.showMenu();
  },
};
