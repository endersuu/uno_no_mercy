export const serverCatalog: Record<
  "zh-CN" | "en" | "ja",
  Record<string, string>
> = {
  "zh-CN": {
    "server.error.spectatorOnly": "只有观战者可以切换视角。",
    "server.error.transferHostOnly": "只有房主可以转让房主。",
    "server.error.hostMustBeOnline": "请选择在线的房间成员。",
    "server.error.invalidSeat": "请选择有效席位。",
    "server.error.spectatorReadOnly":
      "观战者不能操作游戏，请在准备界面加入游戏席位。",
    "server.error.playerCount": "对局人数必须为 {{min}}–{{max}} 人。",
    "server.error.startingPlayer": "无效的起始玩家。",
    "server.error.invalidPlayer": "无效玩家。",
    "server.error.roundFinished": "本局已经结束。",
    "server.error.eliminated": "你已淘汰，请等待本局结束。",
    "server.error.notYourTurn": "还没轮到你。",
    "server.error.rouletteColor": "请先选择轮盘颜色。",
    "server.error.unoOneCard": "只剩一张牌时才能喊 UNO。",
    "server.error.chooseCatchTarget": "请选择要抓漏喊的玩家。",
    "server.error.noMissedUno": "该玩家没有漏喊 UNO。",
    "server.error.challengeUnavailable": "当前不能质疑。",
    "server.error.invalidAction": "无效操作。",
    "server.error.playBeforeDraw": "有可出的牌，请先出牌。",
    "server.error.cardUnplayable": "这张牌现在不能出。",
    "server.error.invalidColor": "请选择有效颜色。",
    "server.error.chooseSwapTarget": "请选择一位尚未淘汰的其他玩家交换手牌。",
    "server.error.serverRoomsFull": "房间已满，请稍后再试。",
    "server.error.roomMissing": "房间不存在或已销毁，请创建新房间。",
    "server.error.reconnectExpired": "重连已超过 5 分钟。",
    "server.error.seatInUse": "这个席位已在另一个页面连接。",
    "server.error.roomStarted": "房间已经开始或结束，不能加入。",
    "server.error.roomFull": "房间已有 8 位玩家。",
    "server.error.notSeated": "请先加入房间。",
    "server.error.staleState": "状态已更新，请重新操作。",
    "server.error.roomClosed": "有玩家已离开，请创建新房间。",
    "server.error.invalidCard": "无效牌。",
    "server.error.choosePlayer": "请选择有效玩家。",
    "server.error.roundInProgress": "本局还未结束。",
    "server.error.invalidReady": "无效准备状态。",
    "server.error.hostOnly": "只有房主可以开始游戏。",
    "server.error.notReady":
      "至少需要 2 位玩家，所有玩家在线并准备后才能开始。",
    "server.error.notPlaying": "当前不在对局中。",
    "server.error.spectator": "你已淘汰，可以观战并等待下一局。",
    "server.error.pauseOwner": "请等待发起暂停的玩家继续。",
    "server.error.paused": "游戏已暂停。",
    "server.error.noDebugRound": "对局尚未开始，暂无调试记录。",
    "server.error.debugRoundMissing":
      "找不到这局的调试记录，请选择当前房间内的对局。",
    "server.error.rateLimited": "操作太频繁，请稍后再试。",
    "server.error.invalidRequest": "无效请求。",
    "server.error.leaveCurrentRoom": "请先离开当前房间。",
    "server.error.createCooldown": "请稍后再创建房间。",
    "server.error.nicknameRequired": "请输入昵称。",
    "server.error.createRateLimited": "创建房间太频繁，请稍后再试。",
    "server.error.invalidRoomLink": "无效房间链接。",
    "server.error.invalidDebugRound": "无效对局记录。",
    "server.error.requestFailed": "请求失败。",
    "server.error.connectionRateLimited": "连接太频繁，请稍后再试。",
    "server.error.connectionsFull": "服务器连接已满，请稍后再试。",
    "server.player.default": "玩家 {{player}}",
    "server.player.empty": "空位",
    "server.reason.emptyHand": "率先出完所有手牌。",
    "server.reason.lastStanding": "其余玩家均已淘汰，成为最后的存活玩家。",
    "server.reason.lastStandingLeft":
      "玩家 {{player}} 离开了房间，其余玩家均已淘汰，最后一名玩家获胜。",
    "server.reason.lastStandingExpired":
      "玩家 {{player}} 断线超过 5 分钟，其余玩家均已淘汰，最后一名玩家获胜。",
    "server.reason.lastStandingMercy":
      "玩家 {{player}} 达到 25 张手牌，触发 Mercy 淘汰；最后一名玩家获胜。",
    "server.log.newRound": "新一局开始，每人 7 张牌。",
    "server.log.eliminated": "玩家 {{player}} 已淘汰。",
    "server.log.mercyEliminated":
      "玩家 {{player}} 达到 25 张手牌，触发 Mercy 淘汰。",
    "server.log.left": "玩家 {{player}} 离开了房间。",
    "server.log.expired": "玩家 {{player}} 断线超过 5 分钟。",
    "server.log.uno": "玩家 {{player}} 喊了 UNO！",
    "server.log.caught": "抓到漏喊 UNO！玩家 {{player}} 罚抽 2 张。",
    "server.log.challengeWon":
      "质疑成功，出牌者承担累计罚抽 {{count}} 张，罚抽清零。",
    "server.log.challengeLost": "质疑失败：罚抽 {{count}} 张，跳过回合。",
    "server.log.rouletteReveal": "轮盘公开翻出 {{count}} 张牌。",
    "server.log.roulette":
      "玩家 {{player}} 完成颜色轮盘，抽取 {{count}} 张，跳过回合。",
    "server.log.penalty": "玩家 {{player}} 接受罚抽 {{count}} 张，跳过回合。",
    "server.log.draw": "玩家 {{player}} 抽了 {{count}} 张牌。",
    "server.log.play": "玩家 {{player}} 打出了一张牌。",
    "server.log.swap": "玩家 {{player}} 与玩家 {{target}} 交换了全部手牌。",
    "server.log.passClockwise": "所有尚未淘汰的玩家按顺时针方向传递手牌。",
    "server.log.passCounterclockwise":
      "所有尚未淘汰的玩家按逆时针方向传递手牌。",
  },
  en: {
    "server.error.spectatorOnly": "Only spectators can switch perspectives.",
    "server.error.transferHostOnly":
      "Only the host can transfer the host role.",
    "server.error.hostMustBeOnline": "Choose an online room member.",
    "server.error.invalidSeat": "Choose a valid seat.",
    "server.error.spectatorReadOnly":
      "Spectators cannot play. Take a player seat in the lobby to join the game.",
    "server.error.playerCount": "Games require {{min}}–{{max}} players.",
    "server.error.startingPlayer": "Invalid starting player.",
    "server.error.invalidPlayer": "Invalid player.",
    "server.error.roundFinished": "This round has ended.",
    "server.error.eliminated":
      "You have been eliminated. Please wait for this round to end.",
    "server.error.notYourTurn": "It is not your turn yet.",
    "server.error.rouletteColor": "Choose a color for the roulette first.",
    "server.error.unoOneCard":
      "You can call UNO only when you have one card left.",
    "server.error.chooseCatchTarget":
      "Choose a player who missed their UNO call.",
    "server.error.noMissedUno": "That player has not missed an UNO call.",
    "server.error.challengeUnavailable": "You cannot challenge right now.",
    "server.error.invalidAction": "Invalid action.",
    "server.error.playBeforeDraw":
      "You have a playable card. Play it before drawing.",
    "server.error.cardUnplayable": "You cannot play that card right now.",
    "server.error.invalidColor": "Choose a valid color.",
    "server.error.chooseSwapTarget":
      "Choose another player still in the round to swap hands with.",
    "server.error.serverRoomsFull":
      "The server has no room slots available. Try again later.",
    "server.error.roomMissing":
      "This room no longer exists. Please create a new room.",
    "server.error.reconnectExpired":
      "The five-minute reconnection window has expired.",
    "server.error.seatInUse": "This seat is already connected in another tab.",
    "server.error.roomStarted":
      "The room has already started or ended. You cannot join.",
    "server.error.roomFull": "The room already has eight players.",
    "server.error.notSeated": "Join a room first.",
    "server.error.staleState": "The state has changed. Please try again.",
    "server.error.roomClosed":
      "There are too few players remaining. Please create a new room.",
    "server.error.invalidCard": "Invalid card.",
    "server.error.choosePlayer": "Choose a valid player.",
    "server.error.roundInProgress": "This round is still in progress.",
    "server.error.invalidReady": "Invalid ready status.",
    "server.error.hostOnly": "Only the host can start the game.",
    "server.error.notReady":
      "At least two players are required. Everyone must be online and ready.",
    "server.error.notPlaying": "There is no round in progress.",
    "server.error.spectator":
      "You have been eliminated. You can watch and join the next round.",
    "server.error.pauseOwner":
      "Wait for the player who paused the game to resume it.",
    "server.error.paused": "The game is paused.",
    "server.error.noDebugRound":
      "The round has not started. No debug record is available yet.",
    "server.error.debugRoundMissing":
      "That debug record was not found. Choose a round from this room.",
    "server.error.rateLimited": "Too many actions. Please try again shortly.",
    "server.error.invalidRequest": "Invalid request.",
    "server.error.leaveCurrentRoom": "Leave your current room first.",
    "server.error.createCooldown":
      "Wait a moment before creating another room.",
    "server.error.nicknameRequired": "Enter a nickname.",
    "server.error.createRateLimited":
      "You are creating rooms too frequently. Try again later.",
    "server.error.invalidRoomLink": "Invalid room link.",
    "server.error.invalidDebugRound": "Invalid round record.",
    "server.error.requestFailed": "The request failed. Please try again.",
    "server.error.connectionRateLimited":
      "Too many connections. Please try again shortly.",
    "server.error.connectionsFull":
      "The server is at connection capacity. Try again later.",
    "server.player.default": "Player {{player}}",
    "server.player.empty": "Empty seat",
    "server.reason.emptyHand": "The first player to empty their hand wins.",
    "server.reason.lastStanding":
      "All other players were eliminated. The last remaining player wins.",
    "server.reason.lastStandingLeft":
      "Player {{player}} left the room. All other players are out; the last remaining player wins.",
    "server.reason.lastStandingExpired":
      "Player {{player}} was disconnected for more than five minutes. All other players are out; the last remaining player wins.",
    "server.reason.lastStandingMercy":
      "Player {{player}} reached 25 cards and was eliminated by the Mercy rule. The last remaining player wins.",
    "server.log.newRound":
      "A new round starts. Each player receives seven cards.",
    "server.log.eliminated": "Player {{player}} was eliminated.",
    "server.log.mercyEliminated":
      "Player {{player}} reached 25 cards and was eliminated by the Mercy rule.",
    "server.log.left": "Player {{player}} left the room.",
    "server.log.expired":
      "Player {{player}} was disconnected for more than five minutes.",
    "server.log.uno": "Player {{player}} called UNO!",
    "server.log.caught":
      "Missed UNO caught! Player {{player}} draws two cards.",
    "server.log.challengeWon":
      "Challenge successful. The offender takes the {{count}}-card penalty and the stack is cleared.",
    "server.log.challengeLost":
      "Challenge failed: draw {{count}} cards and skip the turn.",
    "server.log.rouletteReveal": "Roulette publicly revealed {{count}} cards.",
    "server.log.rouletteReveal_one":
      "Roulette publicly revealed {{count}} card.",
    "server.log.rouletteReveal_other":
      "Roulette publicly revealed {{count}} cards.",
    "server.log.roulette":
      "Player {{player}} completed Color Roulette, drew {{count}} cards, and skipped their turn.",
    "server.log.roulette_one":
      "Player {{player}} completed Color Roulette, drew {{count}} card, and skipped their turn.",
    "server.log.roulette_other":
      "Player {{player}} completed Color Roulette, drew {{count}} cards, and skipped their turn.",
    "server.log.penalty":
      "Player {{player}} accepted the {{count}}-card penalty and skipped their turn.",
    "server.log.draw": "Player {{player}} drew {{count}} cards.",
    "server.log.draw_one": "Player {{player}} drew {{count}} card.",
    "server.log.draw_other": "Player {{player}} drew {{count}} cards.",
    "server.log.play": "Player {{player}} played a card.",
    "server.log.swap":
      "Player {{player}} swapped hands with Player {{target}}.",
    "server.log.passClockwise":
      "All remaining players passed their hands clockwise.",
    "server.log.passCounterclockwise":
      "All remaining players passed their hands counterclockwise.",
  },
  ja: {
    "server.error.spectatorOnly": "視点を切り替えられるのは観戦者だけです。",
    "server.error.transferHostOnly": "ホストを譲れるのは現在のホストだけです。",
    "server.error.hostMustBeOnline":
      "オンラインのルームメンバーを選んでください。",
    "server.error.invalidSeat": "有効な席を選んでください。",
    "server.error.spectatorReadOnly":
      "観戦者はゲームを操作できません。参加するにはロビーでプレイヤー席に座ってください。",
    "server.error.playerCount": "プレイヤーは{{min}}～{{max}}人必要です。",
    "server.error.startingPlayer": "開始プレイヤーが無効です。",
    "server.error.invalidPlayer": "プレイヤーが無効です。",
    "server.error.roundFinished": "このラウンドは終了しました。",
    "server.error.eliminated":
      "脱落しました。このラウンドの終了をお待ちください。",
    "server.error.notYourTurn": "まだあなたの番ではありません。",
    "server.error.rouletteColor": "先にルーレットの色を選んでください。",
    "server.error.unoOneCard": "手札が残り1枚のときだけUNOを宣言できます。",
    "server.error.chooseCatchTarget":
      "UNOの宣言忘れを指摘する相手を選んでください。",
    "server.error.noMissedUno": "そのプレイヤーはUNOの宣言を忘れていません。",
    "server.error.challengeUnavailable": "今はチャレンジできません。",
    "server.error.invalidAction": "操作が無効です。",
    "server.error.playBeforeDraw":
      "出せるカードがあります。先にカードを出してください。",
    "server.error.cardUnplayable": "今はそのカードを出せません。",
    "server.error.invalidColor": "有効な色を選んでください。",
    "server.error.chooseSwapTarget":
      "まだ脱落していない相手を選んで手札を交換してください。",
    "server.error.serverRoomsFull":
      "作成できるルーム数の上限に達しました。しばらくしてからお試しください。",
    "server.error.roomMissing":
      "ルームが存在しないか、削除されました。新しいルームを作成してください。",
    "server.error.reconnectExpired": "再接続できる5分間を過ぎました。",
    "server.error.seatInUse": "この席は別のタブですでに接続されています。",
    "server.error.roomStarted":
      "ルームは開始済み、または終了済みのため参加できません。",
    "server.error.roomFull": "ルームはすでに8人で満員です。",
    "server.error.notSeated": "先にルームに参加してください。",
    "server.error.staleState":
      "状態が更新されました。もう一度操作してください。",
    "server.error.roomClosed":
      "残っているプレイヤーが足りません。新しいルームを作成してください。",
    "server.error.invalidCard": "カードが無効です。",
    "server.error.choosePlayer": "有効なプレイヤーを選んでください。",
    "server.error.roundInProgress": "このラウンドはまだ終了していません。",
    "server.error.invalidReady": "準備状態が無効です。",
    "server.error.hostOnly": "ホストだけがゲームを開始できます。",
    "server.error.notReady":
      "2人以上が必要です。全員が接続して準備完了になると開始できます。",
    "server.error.notPlaying": "現在プレイ中のラウンドはありません。",
    "server.error.spectator":
      "脱落しました。観戦しながら次のラウンドをお待ちください。",
    "server.error.pauseOwner":
      "一時停止したプレイヤーが再開するまでお待ちください。",
    "server.error.paused": "ゲームは一時停止中です。",
    "server.error.noDebugRound":
      "ラウンドが開始されていないため、デバッグ記録はありません。",
    "server.error.debugRoundMissing":
      "デバッグ記録が見つかりません。このルームのラウンドを選んでください。",
    "server.error.rateLimited":
      "操作が多すぎます。しばらくしてからお試しください。",
    "server.error.invalidRequest": "リクエストが無効です。",
    "server.error.leaveCurrentRoom": "先に現在のルームから退出してください。",
    "server.error.createCooldown":
      "次のルームを作成する前に少しお待ちください。",
    "server.error.nicknameRequired": "ニックネームを入力してください。",
    "server.error.createRateLimited":
      "ルームの作成が多すぎます。しばらくしてからお試しください。",
    "server.error.invalidRoomLink": "ルームのリンクが無効です。",
    "server.error.invalidDebugRound": "ラウンドの記録が無効です。",
    "server.error.requestFailed":
      "リクエストに失敗しました。もう一度お試しください。",
    "server.error.connectionRateLimited":
      "接続が多すぎます。しばらくしてからお試しください。",
    "server.error.connectionsFull":
      "サーバーの接続数が上限に達しました。しばらくしてからお試しください。",
    "server.player.default": "プレイヤー{{player}}",
    "server.player.empty": "空席",
    "server.reason.emptyHand": "最初に手札をすべて出し切りました。",
    "server.reason.lastStanding": "ほかの全員が脱落し、最後の1人になりました。",
    "server.reason.lastStandingLeft":
      "プレイヤー{{player}}がルームから退出しました。ほかの全員が脱落し、最後の1人が勝利しました。",
    "server.reason.lastStandingExpired":
      "プレイヤー{{player}}は切断から5分以上経過しました。ほかの全員が脱落し、最後の1人が勝利しました。",
    "server.reason.lastStandingMercy":
      "プレイヤー{{player}}の手札が25枚になり、マーシールールで脱落しました。最後の1人が勝利しました。",
    "server.log.newRound":
      "新しいラウンドが始まりました。各プレイヤーに7枚ずつ配ります。",
    "server.log.eliminated": "プレイヤー{{player}}が脱落しました。",
    "server.log.mercyEliminated":
      "プレイヤー{{player}}の手札が25枚になり、マーシールールで脱落しました。",
    "server.log.left": "プレイヤー{{player}}がルームから退出しました。",
    "server.log.expired": "プレイヤー{{player}}は切断から5分以上経過しました。",
    "server.log.uno": "プレイヤー{{player}}がUNOを宣言しました！",
    "server.log.caught":
      "UNOの宣言忘れを指摘！プレイヤー{{player}}は2枚引きます。",
    "server.log.challengeWon":
      "チャレンジ成功。出したプレイヤーが累積ペナルティの{{count}}枚を引き、ペナルティは解消されます。",
    "server.log.challengeLost":
      "チャレンジ失敗。{{count}}枚引き、順番が飛ばされます。",
    "server.log.rouletteReveal":
      "ルーレットで{{count}}枚のカードを公開しました。",
    "server.log.roulette":
      "プレイヤー{{player}}がカラールーレットで{{count}}枚引き、順番が飛ばされました。",
    "server.log.penalty":
      "プレイヤー{{player}}がペナルティの{{count}}枚を引き、順番が飛ばされました。",
    "server.log.draw": "プレイヤー{{player}}が{{count}}枚引きました。",
    "server.log.play": "プレイヤー{{player}}がカードを出しました。",
    "server.log.swap":
      "プレイヤー{{player}}とプレイヤー{{target}}が手札をすべて交換しました。",
    "server.log.passClockwise": "残っている全員が時計回りに手札を渡しました。",
    "server.log.passCounterclockwise":
      "残っている全員が反時計回りに手札を渡しました。",
  },
};
