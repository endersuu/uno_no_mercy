// Flat translation keys: the i18n instance uses keySeparator: false.
const zhCN = {
  "rules.win.title": "01 / 赢下这一局",
  "rules.win.body":
    "支持 2–8 人，每人 7 张牌。先出完手牌，或成为最后一名未淘汰玩家即可获胜。手牌达到 25 张立即淘汰，留在房间观战，其他人继续。只打单局，不累计分数。所有入座玩家（包括入座的房主）准备后，由房主开始；下一局同样需要入座玩家全部准备，观战者无需准备。",
  "rules.turn.title": "02 / 轮到你时",
  "rules.turn.body":
    "出一张与当前颜色、数字或图案相同的牌；万能牌可随时出。无牌可出时，点击抽牌，自动抽到第一张可出的牌，再由你点击打出。初始翻牌只使用数字牌，7 和 0 的效果不触发。牌堆旁显示当前剩余张数；需要抽牌但牌堆已空时，保留桌面最上面一张牌，把其余弃牌重新洗成抽牌堆。若仍无牌可抽，再将淘汰玩家的手牌洗回牌堆。",
  "rules.stack.title": "03 / 罚抽可以叠加",
  "rules.stack.body":
    "+2、彩色 +4、万能反转 +4、+6、+10 都可叠加。只能接不小于上一张罚抽值的牌，不要求同色。例：+2 → +4 → +6，累计抽 12 张。无法或不愿叠加则抽取累计数量，并跳过回合。",
  "rules.actions.title": "04 / 行动牌与出牌方向",
  "rules.actions.body":
    "跳过：跳过当前方向的下一位。反转：改变出牌方向。跳过所有人：你再出一张。只剩两人时，这三种牌都让你继续。全弃：同时丢弃全部同色牌，其他牌的效果不触发。7：选择一名未淘汰对手交换全部手牌。0：所有未淘汰玩家按当前方向将全部手牌传给下一位；两人时等同交换。最后一张打出立即获胜，不再结算牌面效果。",
  "rules.wild.title": "05 / 万能与颜色轮盘",
  "rules.wild.body":
    "万能 +4 / +6 / +10 由出牌者选择颜色。万能反转 +4 先改变方向，再由新方向的下一位承担罚抽；只剩两人时按本房间约定罚对手。颜色轮盘由下一位选颜色，连续公开翻牌，直到抽到该颜色或达到 25 张淘汰为止（万能牌不算命中颜色），所有抽到的牌加入手牌，并跳过回合。轮盘不能叠加罚抽。",
  "rules.challenge.title": "06 / +4 质疑 · 本房间约定",
  "rules.challenge.body":
    "这是官方 No Mercy 之外的约定规则，适用于彩色 +4 和万能反转 +4。双人万能反转 +4 直接罚对手抽牌（官方双人规则为自己抽）。若出 +4 前，出牌者除该牌以外还持有原当前颜色且当时可出的牌，质疑成功，最后这张 +4 的出牌者承担全部累计罚抽；你抽 0 张，并继续回合，整笔罚抽清零。叠加时，替代牌也必须满足叠加要求，例如接 +4 时同色数字牌或 +2 不算。质疑失败，你抽累计罚抽数 +2 张并跳过回合，整笔罚抽同样清零。例如累计 12 张：质疑成功对方抽 12 张、你抽 0 张；失败你抽 14 张。选择叠加或接受罚抽，视为放弃此次质疑。服务器判定，不公开对方手牌。",
  "rules.uno.title": "07 / 记得喊 UNO",
  "rules.uno.body":
    "出牌后只剩一张牌时，必须手动点击 UNO。交换或传递手牌后剩一张，也需要手动点击；无需等到自己的回合。任意未淘汰对手若在下一次有效回合操作前抓到漏喊，你罚抽 2 张。多个人漏喊时，可以选择要抓的玩家。",
  "rules.connection.title": "08 / 暂停、重连与离开",
  "rules.connection.body":
    "随时可查看本说明；仍在局中的玩家打开规则会暂停全桌，仅发起人可继续。未淘汰玩家断线时自动暂停，原浏览器原标签页在 5 分钟内可重连，手动暂停不会延长期限。主动离开或重连超时视为该玩家退出，其他人继续；只剩一人时获胜。淘汰玩家看规则或断线不会暂停全桌。房主可主动将身份转交给其他在线成员，离开后会自动转交。观战者断线后直接离开，不会暂停游戏；空房自动销毁。",
  "rules.privacy.title": "09 / 房间与隐私",
  "rules.privacy.body":
    "分享房间链接即可邀请朋友，不需要登录。最多 8 位玩家入座；开局后或席位已满时，新加入者进入观战席。观战者可以选择任意玩家的视角，查看其手牌和场上的牌，并随时切换，但不能操作游戏。玩家只能看到自己的手牌和其他人的手牌数量。准备界面会显示观战者；本局结束后，大家可自行在游戏席和观战席之间移动，有空位即可入座。重连凭证只存在当前标签页中，请勿清理网站数据。房间保存在服务器内存中，服务器重启会清空房间。",
  "rules.card.number.title": "普通数字牌 · 1–6、8、9",
  "rules.card.number.effect":
    "没有额外效果。打出后轮到当前方向的下一位未淘汰玩家。",
  "rules.card.number.note":
    "匹配当前颜色，或与桌面数字相同就能出。例如红色 5 可以接任意红色牌，也可以接其他颜色的 5。",
  "rules.card.seven.title": "数字 7 · 交换手牌",
  "rules.card.seven.effect":
    "选择一名未淘汰对手，交换你们剩余的全部手牌。之后按当前方向轮到下一位。",
  "rules.card.seven.note":
    "颜色不影响换手效果。若 7 是你的最后一张牌，直接获胜，不再换手。",
  "rules.card.zero.title": "数字 0 · 传递手牌",
  "rules.card.zero.effect":
    "所有未淘汰玩家按当前出牌方向，把全部手牌传给下一位。只剩两人时等同于双方交换。",
  "rules.card.zero.note":
    "若 0 是你的最后一张牌，直接获胜。开局翻出的 0 或 7 不触发换手。",
  "rules.card.skip.title": "跳过 · 单圆斜杠",
  "rules.card.skip.effect":
    "跳过当前方向下一位未淘汰玩家的回合；只剩两人时，你可以再出一张。",
  "rules.card.skip.note": "需要与当前颜色相同，或接在另一张「跳过」上。",
  "rules.card.reverse.title": "反转 · 双箭头",
  "rules.card.reverse.effect":
    "改变出牌方向；在双人局中等同于跳过对手，由你继续出牌。",
  "rules.card.reverse.note":
    "这张彩色反转牌不会让任何人抽牌，与黑色「万能反转 +4」不同。",
  "rules.card.skipAll.title": "跳过所有人 · 双圆斜杠",
  "rules.card.skipAll.effect":
    "跳过其他所有玩家，你再出一张；双人局中只跳过对手。",
  "rules.card.skipAll.note":
    "多人局会跳过所有对手；普通跳过只跳过下一位。这两种牌属于不同图案，异色时不能只凭图案互接。",
  "rules.card.discardAll.title": "全弃 · 牌叠与向下箭头",
  "rules.card.discardAll.effect":
    "一次打出这张牌和手里所有同色牌，随后轮到当前方向的下一位。",
  "rules.card.discardAll.note":
    "例如绿色全弃会带走所有绿色手牌。被一起丢弃的 7、0、罚抽等牌不触发效果；黑色万能牌不算同色。",
  "rules.card.draw2.title": "彩色 +2 · 抽二",
  "rules.card.draw2.effect":
    "下一位抽 2 张并跳过回合，或用 +2、+4、+6、+10 叠加，把罚抽继续传下去。",
  "rules.card.draw2.note":
    "普通出牌需匹配颜色或 +2 图案；用于叠加时只比较罚抽数值，不要求同色。",
  "rules.card.draw4.title": "彩色 +4 · 抽四",
  "rules.card.draw4.effect":
    "下一位抽 4 张并跳过回合，或用 +4、+6、+10 叠加；本房间也允许受罚玩家质疑。",
  "rules.card.draw4.note":
    "普通出牌需匹配颜色或彩色 +4 图案，不能自由选颜色。质疑检查的是出牌前是否另有原当前颜色且当时可出的牌。",
  "rules.card.wild4.title": "万能反转 +4 · 黑色牌",
  "rules.card.wild4.effect":
    "你选择颜色并反转方向，新方向下一位承担 +4，可以叠加或质疑。只剩两人时罚对手。",
  "rules.card.wild4.note":
    "保留本房间约定：官方双人规则原本让出牌者自己抽 4 张，本房间改为罚对手，并允许 +4 质疑。没有待处理罚抽时可接任意牌。",
  "rules.card.wild6.title": "万能 +6 · 黑色牌",
  "rules.card.wild6.effect":
    "你选择颜色，下一位抽 6 张并跳过回合，或用 +6、+10 继续叠加。",
  "rules.card.wild6.note":
    "没有待处理罚抽时可接任意牌；不能用它接 +10。这张牌不能质疑。",
  "rules.card.wild10.title": "万能 +10 · 黑色牌",
  "rules.card.wild10.effect":
    "你选择颜色，下一位抽 10 张并跳过回合；受罚者只能用另一张 +10 叠加。",
  "rules.card.wild10.note":
    "没有待处理罚抽时可接任意牌。这张牌不能质疑；抽牌过程中达到 25 张立即淘汰。",
  "rules.card.roulette.title": "颜色轮盘 · 四色圆盘",
  "rules.card.roulette.effect":
    "由下一位选择一种颜色，然后连续翻牌，直到翻到该颜色或达到 25 张淘汰；抽到的牌归该玩家，并跳过其回合。",
  "rules.card.roulette.note":
    "黑色万能牌不算命中颜色。翻牌会公开记录在本局动态中。此牌不能叠加，也不能接待处理的罚抽。",
} as const;

const en = {
  "rules.win.title": "01 / Winning the round",
  "rules.win.body":
    "For 2–8 players, with 7 cards dealt to each. Win by playing your last card or being the last player who has not been eliminated. Reaching 25 cards eliminates you immediately; you can stay and spectate while the others continue. Each round stands alone, with no cumulative scoring. All seated players, including a seated host, must be ready before the host starts the round. The next round also requires all seated players to be ready; spectators do not need to ready up.",
  "rules.turn.title": "02 / On your turn",
  "rules.turn.body":
    "Play a card that matches the current color, number, or symbol; wild cards can be played on any color. If you have no playable card, draw: the game automatically draws until you get a playable card, which you then select to play. The starting card is always a number card; a starting 7 or 0 does not trigger its effect. The count beside the draw pile shows how many cards remain. When a card is needed and the draw pile is empty, the top discard stays on the table and the other discards are reshuffled into the draw pile. If there are still no cards to draw, shuffle eliminated players’ hands back into the draw pile.",
  "rules.stack.title": "03 / Stacking draw penalties",
  "rules.stack.body":
    "+2, colored +4, Wild Reverse +4, +6, and +10 can all be stacked. Each card must have a draw value at least as high as the previous card; colors do not need to match. For example, +2 → +4 → +6 adds up to 12 cards. If you cannot or choose not to stack, draw the accumulated total and lose your turn.",
  "rules.actions.title": "04 / Action cards and play direction",
  "rules.actions.body":
    "Skip: skip the next player in the current direction. Reverse: change the direction of play. Skip Everyone: play again. With only two players remaining, all three let you play again. Discard All: discard every card of the same color at once, without activating the other cards' effects. 7: choose an opponent who has not been eliminated and swap all your remaining cards. 0: every player who has not been eliminated passes their entire hand to the next player in the current direction; with two players, this is a swap. Playing your last card wins immediately, without resolving its effect.",
  "rules.wild.title": "05 / Wild cards and Wild Color Roulette",
  "rules.wild.body":
    "The player who plays a wild +4, +6, or +10 chooses the color. Wild Reverse +4 reverses direction first, then gives the draw penalty to the next player in the new direction; with only two players remaining, our house rule gives it to the opponent. For Wild Color Roulette, the next player chooses a color and reveals cards publicly until they draw that color or reach 25 cards and are eliminated. Wild cards do not count as a color match. They keep every card drawn and lose their turn. Wild Color Roulette cannot stack a draw penalty.",
  "rules.challenge.title": "06 / Challenging +4 · House rule",
  "rules.challenge.body":
    "This house rule is not part of the official No Mercy rules. It applies to colored +4 and Wild Reverse +4. With two players, Wild Reverse +4 makes the opponent draw; the official two-player rule makes the player who played it draw instead. A challenge succeeds if, immediately before playing +4, that player held another card of the then-current color that was playable at that moment. The player who played the latest +4 draws the entire accumulated penalty; you draw 0, keep your turn, and the whole penalty is cleared. When stacking, the alternative card must also meet the stacking requirement: a number card of the same color or a +2 does not count when responding to +4. If the challenge fails, you draw the accumulated penalty plus 2 cards and lose your turn; the whole penalty is still cleared. For a total of 12: success makes the other player draw 12 and you draw 0; failure makes you draw 14. Stacking or accepting the penalty gives up this chance to challenge. The server checks the result without revealing the other player's hand.",
  "rules.uno.title": "07 / Remember to call UNO",
  "rules.uno.body":
    "After playing a card, if you have one card left, you must press UNO yourself. Do the same if swapping or passing hands leaves you with one card; you do not need to wait for your turn. If any opponent who has not been eliminated catches your missed call before the next valid turn action, you draw 2 cards. If several players missed their call, choose whom to catch.",
  "rules.connection.title": "08 / Pausing, reconnecting, and leaving",
  "rules.connection.body":
    "You can read these rules at any time. Opening them while you are still in the round pauses the whole table; only the player who paused can resume. A player who has not been eliminated disconnecting also pauses play. Reconnect in the same browser tab within 5 minutes; a manual pause does not extend that deadline. Leaving or missing the reconnect deadline removes that player from the round while the others continue; the last remaining player wins. An eliminated player opening the rules or disconnecting does not pause the table. The host can transfer their role to another online member; it transfers automatically when the host leaves. Spectators leave immediately on disconnect without pausing play. Empty rooms are deleted automatically.",
  "rules.privacy.title": "09 / Rooms and privacy",
  "rules.privacy.body":
    "Invite friends by sharing the room link; no sign-in is needed. Rooms seat up to 8 players. New arrivals spectate when a round has started or all seats are taken. Spectators can choose any player’s perspective, see that player’s hand and the table, and switch at any time, but cannot play. Players can see only their own hand and everyone else’s card count. Spectators are listed in the lobby. Between rounds, members can move themselves to the spectator area or take an open player seat. The host can transfer their role to another online member. Spectators leave immediately on disconnect without interrupting the game. Your reconnect credential stays in the current browser tab, so do not clear the site's data. Rooms are stored in server memory and are cleared when the server restarts.",
  "rules.card.number.title": "Number cards · 1–6, 8, 9",
  "rules.card.number.effect":
    "No extra effect. Play passes to the next player who has not been eliminated, in the current direction.",
  "rules.card.number.note":
    "Match the current color or the number on the top card. For example, a red 5 can follow any red card or a 5 of another color.",
  "rules.card.seven.title": "7 · Swap hands",
  "rules.card.seven.effect":
    "Choose an opponent who has not been eliminated and swap all your remaining cards. Play then passes to the next player in the current direction.",
  "rules.card.seven.note":
    "The card's color does not affect the swap. If 7 is your last card, you win immediately and do not swap.",
  "rules.card.zero.title": "0 · Pass hands",
  "rules.card.zero.effect":
    "Every player who has not been eliminated passes their entire hand to the next player in the current direction. With only two players remaining, the two hands are swapped.",
  "rules.card.zero.note":
    "If 0 is your last card, you win immediately. A 0 or 7 turned up to start the round does not trigger a hand swap.",
  "rules.card.skip.title": "Skip · Single crossed circle",
  "rules.card.skip.effect":
    "Skip the next player who has not been eliminated, in the current direction. With only two players remaining, you play again.",
  "rules.card.skip.note":
    "Match the current color or play it on another Skip card.",
  "rules.card.reverse.title": "Reverse · Two arrows",
  "rules.card.reverse.effect":
    "Reverse the direction of play. With two players, this acts as a Skip: your opponent is skipped and you play again.",
  "rules.card.reverse.note":
    "This colored Reverse card does not make anyone draw. It is different from the black Wild Reverse +4 card.",
  "rules.card.skipAll.title": "Skip Everyone · Two crossed circles",
  "rules.card.skipAll.effect":
    "Skip every other player and play again. With two players, only your opponent is skipped.",
  "rules.card.skipAll.note":
    "In a multiplayer round, this skips all opponents; a regular Skip skips only the next player. These cards have different symbols, so they cannot follow each other in different colors just by matching the symbol.",
  "rules.card.discardAll.title": "Discard All · Card stack and down arrow",
  "rules.card.discardAll.effect":
    "Play this card and discard all the other cards of the same color from your hand at once. Play then passes to the next player in the current direction.",
  "rules.card.discardAll.note":
    "For example, a green Discard All removes every green card from your hand. Extra 7s, 0s, and draw cards discarded this way do not activate their effects. Black wild cards do not count as the same color.",
  "rules.card.draw2.title": "Colored +2 · Draw 2",
  "rules.card.draw2.effect":
    "The next player draws 2 cards and loses their turn, or stacks a +2, +4, +6, or +10 to pass the accumulated penalty on.",
  "rules.card.draw2.note":
    "For a normal play, match the color or the +2 symbol. When stacking, only the draw value matters; colors do not need to match.",
  "rules.card.draw4.title": "Colored +4 · Draw 4",
  "rules.card.draw4.effect":
    "The next player draws 4 cards and loses their turn, or stacks a +4, +6, or +10. Our house rule also lets the player facing the penalty challenge this card.",
  "rules.card.draw4.note":
    "For a normal play, match the color or the colored +4 symbol; you cannot choose a new color. A challenge checks whether the player held another playable card of the then-current color before playing this card.",
  "rules.card.wild4.title": "Wild Reverse +4 · Black card",
  "rules.card.wild4.effect":
    "Choose the color and reverse direction. The next player in the new direction faces +4 and may stack or challenge. With only two players remaining, the penalty goes to your opponent.",
  "rules.card.wild4.note":
    "Our house rule is preserved: the official two-player rule makes the player who played this card draw 4; here, the opponent faces the penalty, and +4 challenges are allowed. With no pending draw penalty, this can follow any card.",
  "rules.card.wild6.title": "Wild Draw 6 · Black card",
  "rules.card.wild6.effect":
    "Choose the color. The next player draws 6 cards and loses their turn, or stacks a +6 or +10 to pass the penalty on.",
  "rules.card.wild6.note":
    "With no pending draw penalty, this can follow any card. It cannot be stacked on +10. This card cannot be challenged.",
  "rules.card.wild10.title": "Wild Draw 10 · Black card",
  "rules.card.wild10.effect":
    "Choose the color. The next player draws 10 cards and loses their turn; they can stack only another +10.",
  "rules.card.wild10.note":
    "With no pending draw penalty, this can follow any card. This card cannot be challenged. Reaching 25 cards while drawing eliminates the player immediately.",
  "rules.card.roulette.title": "Wild Color Roulette · Four-color circle",
  "rules.card.roulette.effect":
    "The next player chooses a color, then reveals cards until that color appears or they reach 25 cards and are eliminated. They keep all cards drawn and lose their turn.",
  "rules.card.roulette.note":
    "Black wild cards do not count as a color match. Revealed cards are shown publicly in the round activity. This card cannot be stacked or played in response to a pending draw penalty.",
} satisfies Record<keyof typeof zhCN, string>;

const ja = {
  "rules.win.title": "01 / ラウンドの勝ち方",
  "rules.win.body":
    "2–8人で遊べます。最初の手札は1人7枚。手札を出し切るか、脱落せずに最後の1人になると勝ちです。手札が25枚に達すると即座に脱落しますが、ルームに残って観戦でき、ほかのプレイヤーは続行します。ラウンドごとの勝負で、得点は累積しません。着席したプレイヤー全員が準備完了にしたら、ホストが開始します。ホストも着席している場合は準備完了が必要です。次のラウンドも着席した全員の準備完了が必要ですが、観戦者は不要です。",
  "rules.turn.title": "02 / 自分の手番では",
  "rules.turn.body":
    "現在の色、数字、または記号が一致するカードを1枚出します。ワイルドカードはどの色にも出せます。出せるカードがない場合はカードを引きます。出せるカードが見つかるまで自動で引き、そのカードは自分で選んで出します。開始時に場へ出すカードは数字カードのみで、7や0の効果は発動しません。山札の横に残り枚数が表示されます。カードを引くときに山札が空なら、捨て札の一番上を場に残し、それ以外の捨て札をシャッフルして山札に戻します。それでも引けるカードがない場合は、脱落したプレイヤーの手札をシャッフルして山札に戻します。",
  "rules.stack.title": "03 / ドローの重ね出し",
  "rules.stack.body":
    "+2、色付きの+4、ワイルドリバース +4、+6、+10は重ね出しできます。直前のカードのドロー枚数以上のカードだけを重ねられ、色は一致しなくてもかまいません。例：+2 → +4 → +6なら合計12枚です。重ねられない場合、または重ねない場合は、累積した枚数を引いて手番を失います。",
  "rules.actions.title": "04 / アクションカードと進行方向",
  "rules.actions.body":
    "スキップ：現在の方向で次のプレイヤーの手番を飛ばします。リバース：進行方向を逆にします。全員スキップ：もう一度自分が出せます。残り2人のときは、この3種類すべてでもう一度自分の手番になります。ディスカードオール：同じ色のカードをすべて一度に捨てます。一緒に捨てたカードの効果は発動しません。7：脱落していない相手を1人選び、残りの手札をすべて交換します。0：脱落していない全員が、現在の方向で次のプレイヤーに手札をすべて渡します。2人なら手札の交換になります。最後の1枚を出すと即座に勝ちとなり、そのカードの効果は処理しません。",
  "rules.wild.title": "05 / ワイルドとワイルドカラールーレット",
  "rules.wild.body":
    "ワイルドの+4、+6、+10は、出したプレイヤーが色を選びます。ワイルドリバース +4は先に進行方向を逆にし、変更後の方向で次のプレイヤーがドローの対象になります。残り2人のときは、このルームのハウスルールで相手が対象になります。ワイルドカラールーレットでは次のプレイヤーが色を選び、その色が出るか、手札が25枚に達して脱落するまで、カードを公開しながらめくります。ワイルドカードは色の一致として扱いません。引いたカードはすべてそのプレイヤーの手札になり、手番を失います。ワイルドカラールーレットでドローを重ねることはできません。",
  "rules.challenge.title": "06 / +4へのチャレンジ · ハウスルール",
  "rules.challenge.body":
    "これは公式のNo Mercyにはないハウスルールで、色付きの+4とワイルドリバース +4に適用されます。2人のとき、ワイルドリバース +4では相手がカードを引きます。公式の2人用ルールでは、出した本人が引きます。+4を出す直前に、その時点で有効だった色で、かつその時点で出せる別のカードを持っていた場合、チャレンジ成功です。最後の+4を出したプレイヤーが累積ペナルティの全枚数を引き、あなたは0枚で手番を続けます。累積ペナルティはすべて解除されます。重ね出し中は、別のカードも重ね出しの条件を満たす必要があります。例えば+4に重ねる場面では、同じ色の数字カードや+2は該当しません。チャレンジ失敗なら、あなたが累積枚数に2枚を加えて引き、手番を失います。この場合も累積ペナルティはすべて解除されます。合計12枚の場合、成功なら相手が12枚、あなたは0枚。失敗ならあなたが14枚引きます。重ね出し、またはペナルティを受け入れて引くことを選ぶと、そのチャレンジの機会を放棄します。判定はサーバーが行い、相手の手札は公開されません。",
  "rules.uno.title": "07 / UNO宣言を忘れずに",
  "rules.uno.body":
    "カードを出して手札が残り1枚になったら、自分でUNOボタンを押してください。手札の交換や受け渡しで1枚になった場合も同様です。自分の手番を待つ必要はありません。次の有効な手番の操作が行われる前に、脱落していない相手から宣言忘れを指摘されると、2枚引きます。複数のプレイヤーが宣言を忘れた場合は、指摘する相手を選べます。",
  "rules.connection.title": "08 / 一時停止・再接続・退出",
  "rules.connection.body":
    "この説明はいつでも読めます。まだラウンドに参加中のプレイヤーがルールを開くと全員の対戦が一時停止し、停止した本人だけが再開できます。脱落していないプレイヤーの接続が切れた場合も自動で一時停止します。同じブラウザーの同じタブから5分以内なら再接続できます。手動で一時停止しても期限は延びません。自分で退出した場合や再接続の期限を過ぎた場合は、そのプレイヤーがラウンドから抜け、ほかのプレイヤーは続行します。残り1人になれば勝ちです。脱落したプレイヤーがルールを開いたり接続が切れたりしても、全員の対戦は停止しません。ホストはほかのオンラインメンバーに役割を譲れます。ホストが退出すると役割は自動で引き継がれます。観戦者は切断時に即座に退出し、対戦は停止しません。空のルームは自動で削除されます。",
  "rules.privacy.title": "09 / ルームとプライバシー",
  "rules.privacy.body":
    "ルームのリンクを共有するだけで友達を招待でき、ログインは不要です。最大8人まで着席できます。ラウンド開始後や満席時に参加した人は観戦席に入ります。観戦者は任意のプレイヤーの視点を選び、その手札と場のカードを見られ、いつでも視点を切り替えられますが、ゲームの操作はできません。プレイヤーが見られるのは自分の手札と、ほかの人の手札の枚数だけです。ロビーには観戦者も表示されます。ラウンド間には自分で観戦席へ移動したり、空いているプレイヤー席に座ったりできます。ホストはほかのオンラインメンバーに役割を譲れます。観戦者は切断時に即座に退出し、ゲームを中断しません。再接続用の認証情報は現在のタブにのみ保存されるため、サイトのデータを消去しないでください。ルームはサーバーのメモリー上に保存され、サーバーを再起動すると消去されます。",
  "rules.card.number.title": "数字カード · 1–6、8、9",
  "rules.card.number.effect":
    "追加の効果はありません。現在の方向で、次の脱落していないプレイヤーに手番が移ります。",
  "rules.card.number.note":
    "現在の色、または場の一番上の数字と一致すれば出せます。例えば赤の5は、赤のカードならどれにでも、または別の色の5に出せます。",
  "rules.card.seven.title": "7 · 手札の交換",
  "rules.card.seven.effect":
    "脱落していない相手を1人選び、お互いの残りの手札をすべて交換します。その後、現在の方向で次のプレイヤーに手番が移ります。",
  "rules.card.seven.note":
    "カードの色は交換の効果に影響しません。7が最後の1枚なら即座に勝ちとなり、交換は行いません。",
  "rules.card.zero.title": "0 · 手札を渡す",
  "rules.card.zero.effect":
    "脱落していない全員が、現在の進行方向で次のプレイヤーに手札をすべて渡します。残り2人なら、お互いの手札を交換します。",
  "rules.card.zero.note":
    "0が最後の1枚なら即座に勝ちです。開始時に場に出た0や7では手札の交換は発動しません。",
  "rules.card.skip.title": "スキップ · 斜線入りの丸1つ",
  "rules.card.skip.effect":
    "現在の方向で、次の脱落していないプレイヤーの手番を飛ばします。残り2人なら、もう一度自分が出せます。",
  "rules.card.skip.note":
    "現在の色と同じか、別のスキップカードの上に出す必要があります。",
  "rules.card.reverse.title": "リバース · 2本の矢印",
  "rules.card.reverse.effect":
    "進行方向を逆にします。2人のときは相手をスキップするのと同じで、もう一度自分が出せます。",
  "rules.card.reverse.note":
    "この色付きのリバースには、カードを引かせる効果はありません。黒い「ワイルドリバース +4」とは異なります。",
  "rules.card.skipAll.title": "全員スキップ · 斜線入りの丸2つ",
  "rules.card.skipAll.effect":
    "ほかの全員をスキップし、もう一度自分が出せます。2人のときは相手だけをスキップします。",
  "rules.card.skipAll.note":
    "3人以上の対戦では相手全員を飛ばしますが、通常のスキップは次の1人だけです。この2種類は記号が異なるため、色が違う場合は同じ記号として互いに重ねて出すことはできません。",
  "rules.card.discardAll.title": "ディスカードオール · カードの束と下向き矢印",
  "rules.card.discardAll.effect":
    "このカードと、手札にある同じ色のカードをすべて一度に出します。その後、現在の方向で次のプレイヤーに手番が移ります。",
  "rules.card.discardAll.note":
    "例えば緑のディスカードオールなら、緑の手札をすべて捨てられます。一緒に捨てた7、0、ドローなどの効果は発動しません。黒いワイルドカードは同じ色に含まれません。",
  "rules.card.draw2.title": "色付き+2 · ドロー2",
  "rules.card.draw2.effect":
    "次のプレイヤーは2枚引いて手番を失うか、+2、+4、+6、+10を重ねて累積ペナルティを次へ回します。",
  "rules.card.draw2.note":
    "通常は色か+2の記号を合わせて出します。ドローの重ね出しでは枚数だけを比較し、色は一致しなくてもかまいません。",
  "rules.card.draw4.title": "色付き+4 · ドロー4",
  "rules.card.draw4.effect":
    "次のプレイヤーは4枚引いて手番を失うか、+4、+6、+10を重ねます。このルームでは、ペナルティを受けるプレイヤーがチャレンジすることもできます。",
  "rules.card.draw4.note":
    "通常は色か色付き+4の記号を合わせて出し、自由に色を選ぶことはできません。チャレンジでは、出す直前に有効だった色で、その時点で出せる別のカードを持っていたかを確認します。",
  "rules.card.wild4.title": "ワイルドリバース +4 · 黒いカード",
  "rules.card.wild4.effect":
    "色を選び、進行方向を逆にします。変更後の方向で次のプレイヤーが+4の対象になり、重ね出しやチャレンジができます。残り2人なら相手が対象です。",
  "rules.card.wild4.note":
    "このルームのハウスルールを適用します。公式の2人用ルールでは出した本人が4枚引きますが、ここでは相手が対象になり、+4へのチャレンジも可能です。未処理のドローペナルティがなければ、どのカードにも出せます。",
  "rules.card.wild6.title": "ワイルドドロー6 · 黒いカード",
  "rules.card.wild6.effect":
    "色を選びます。次のプレイヤーは6枚引いて手番を失うか、+6または+10を重ねてペナルティを次へ回します。",
  "rules.card.wild6.note":
    "未処理のドローペナルティがなければ、どのカードにも出せます。+10への重ね出しには使えません。このカードにはチャレンジできません。",
  "rules.card.wild10.title": "ワイルドドロー10 · 黒いカード",
  "rules.card.wild10.effect":
    "色を選びます。次のプレイヤーは10枚引いて手番を失います。重ねられるのは別の+10だけです。",
  "rules.card.wild10.note":
    "未処理のドローペナルティがなければ、どのカードにも出せます。このカードにはチャレンジできません。引く途中でも手札が25枚に達すると即座に脱落します。",
  "rules.card.roulette.title": "ワイルドカラールーレット · 4色の円盤",
  "rules.card.roulette.effect":
    "次のプレイヤーが色を1つ選び、その色が出るか、手札が25枚に達して脱落するまでカードをめくります。引いたカードはすべてそのプレイヤーの手札になり、手番を失います。",
  "rules.card.roulette.note":
    "黒いワイルドカードは色の一致として扱いません。めくったカードはラウンドの履歴に公開されます。このカードは重ね出しできず、未処理のドローペナルティへの応答にも使えません。",
} satisfies Record<keyof typeof zhCN, string>;

export const rulesCatalog = { "zh-CN": zhCN, en, ja };
