# Translation glossary: English → 繁體中文 (zh-Hant) · 简体中文 (zh-Hans)

The game's translations share these terms. Use them exactly; if a term is missing, pick one, use it everywhere, and
add it here.

## Register and voice

- **繁體中文**: standard written Chinese, neutral between Taiwan and Hong Kong. Not Cantonese colloquial (no 咗、嘅、唔、
  佢、係、嘢), and no Taiwan-only slang. Taiwan-standard computing words where TW and HK differ (軟體, 資料, 檔案, 螢幕,
  設定, 滑鼠, 影片, 程式, 預設).
- **简体中文**: proper Mainland usage, not a character conversion of the 繁 line: 软件, 数据, 文件, 屏幕, 设置, 鼠标, 视频,
  程序, 默认, 存档, 加载, 网络, 信息, 质量, 帧率, 分辨率, 纹理, 全屏, 菜单, 窗口, 用户. Mainland quotation marks “” ‘’.
- 繁 uses 「」 and 『』 for quotes. Both use full-width punctuation (，。？！：；……——), except inside code-like text
  (`// TODO`, `_cut/`, `NPC_10`, file names, `[ PRINT ]`) which stays as written.
- **Tone**: dry, deadpan, understated, funny before sad (The Stanley Parable's register, never its lines). Short
  sentences. Don't explain jokes, don't add words, don't make it cute or wordy. People in the maze speak plainly.
- **The dev** (the developer, who speaks only in typed captions): a tired solo programmer typing to themself. Terse,
  casual written Chinese, little punctuation fuss, lower-key: 「好。」「嗯。」「算了。」「行吧。」(简: 「行吧。」is fine,
  繁 prefers 「好吧。」). Never gendered. Before the dev knows, the player is 「機器人／机器人」 or 「它」; after, 「你」.
  The dev never says 他/她 about the player.
- Small Hong Kong details in the story (iced lemon tea, less sweet = 凍檸茶，少甜 / 冻柠茶，少甜; lunch at the desk;
  the noodle place) stay as they are: they are the dev's life, not translation choices.

## Names (stay in Latin letters)

The game name **UNSUPERVISED** stays in Latin capitals. Every person's name stays in Latin letters: Rook, Mara, Ivo,
Cass, Oren, Pell, Juno, Bram, Tamsin, Ewan, Fen, Kit, Sol, Dace, Lio, Wren, Tove, Arlo, Hollis, Remy. Write them
into Chinese with no spaces around them: 「Mara說」, 「Bram的斧頭」, 「跟Juno說話」. Arabic numbers and key names keep one
space on each side (「第 3 天」, 「按 E 交談」).
Code-like names stay as written: `NPC_01`, `_cut/`, `// TODO`, `Level_01`, `mzkid99`, `forgotten_names_final_v3`,
`delete_tool`, `v1.0`, `v0.1`.

## Keys and markup (must survive translation)

- Keyboard keys stay as written: E, Q, C, X, Tab, Esc, Space, Shift, Enter, ← → ↑ ↓, 1–4.
- **Slots** `{name}`, `{n}`, `{day}`, `{zone}`, `{husk}`, `{person}`, `{0}`, `{label}`… are filled by code. Every
  slot in the English must appear in the translation exactly as written (same spelling, same count); move it wherever
  Chinese word order wants it. Never translate a slot name. `{E}` in "Hold{E} to…" is a slot (it becomes a key cap).
- **Typed-caption markup** (only in the dev's lines): `{p}` a 0.6 s pause, `{p2}` a 1.2 s pause, `{del:N}` types the
  last N characters away again (backspace, one character = one Chinese character or one punctuation mark or one
  Latin letter or a space), `…` pauses on its own. Keep the pauses where the beat falls in Chinese. For a `{del:N}`
  edit, recreate the gag in Chinese: the dev types something, deletes it, types something else. Count N exactly over
  what was typed just before it (characters, not bytes). Example: `I think I lo{del:2}like this game.` →
  `我覺得我愛{del:1}喜歡這個遊戲。` (types 「我覺得我愛」, takes back 「愛」, goes on). Read the typed text backwards to check.
- Patch-note tags stay in English capitals: `FIXED`, `ADDED`, `REMOVED`, `KNOWN`, `NEXT`, `EMPTIED`, `ERROR`,
  `RESTORED`. The text after the tag is translated.
- Capitalised UI shouting (`OUT OF BOUNDS`, `SCRIPT TERMINAL`, `CONSOLE`, `INPUT:`) is translated; Chinese has no
  capitals, so just translate (「超出邊界」, 「劇本終端機」).

## The world

| English | 繁體 | 简体 |
|---|---|---|
| the maze | 迷宮 | 迷宫 |
| the base (walled clearing in the middle) | 營地 | 营地 |
| test area | 測試區 | 测试区 |
| gate / the north gate | 閘門／北閘門 | 闸门／北闸门 |
| gate wheel | 閘門轉輪 | 闸门转轮 |
| wall / wall top / outer wall | 牆／牆頂／外牆 | 墙／墙顶／外墙 |
| root wall | 根牆 | 根墙 |
| zone (A–F; letters stay) | 區域 (A 區) | 区域 (A 区) |
| Ashen Reach · Mossdeep · Sunscar · Chalkfield · Thornwall · Duskmere | 灰燼原 · 深苔 · 日痕 · 白堊野 · 荊牆 · 暮湖 | 灰烬原 · 深苔 · 日痕 · 白垩野 · 荆墙 · 暮湖 |
| landmark | 地標 | 地标 |
| the sealed zone / the sealed door | 封閉區／封閉之門 | 封闭区／封闭之门 |
| the grey zone | 灰色地帶 | 灰色地带 |
| white model (untextured ring) | 白模 | 白模 |
| vault | 密室 | 密室 |
| the lift | 升降梯 | 升降梯 |
| the shaft | 豎井 | 竖井 |
| burrow | 洞穴 | 洞穴 |
| your room | 你的房間 | 你的房间 |
| the duty board | 告示板 | 告示板 |
| the Chart House | 製圖屋 | 制图屋 |
| cookhouse / kitchen | 伙房／廚房 | 伙房／厨房 |
| clinic / healer's | 診所／醫者那裡 | 诊所／医者那里 |
| workshop | 工坊 | 工坊 |
| campfire / the fire | 營火 | 营火 |
| bell tower | 鐘樓 | 钟楼 |
| shelter / bedroll | 棚屋／鋪蓋 | 棚屋／铺盖 |
| hut | 小屋 | 小屋 |
| pen (animals) | 圍欄 | 围栏 |
| store (supplies) | 倉庫 | 仓库 |
| the truck | 卡車 | 卡车 |
| wreck | 殘骸 | 残骸 |
| dusk / night / dawn / day | 黃昏／夜晚／黎明／白天 | 黄昏／夜晚／黎明／白天 |
| the dusk bell / horn | 黃昏鐘聲／號角 | 黄昏钟声／号角 |
| the roots glow | 樹根發光 | 树根发光 |

## The story and its machinery

| English | 繁體 | 简体 |
|---|---|---|
| the dev / the developer | 開發者 | 开发者 |
| the test bot / the bot | 測試機器人／機器人 | 测试机器人／机器人 |
| test (Test #{n}) | 測試 (測試 #{n}) | 测试 (测试 #{n}) |
| Husk(s) | 空殼 | 空壳 |
| character (a game character) | 角色 | 角色 |
| cut (a character is cut) | 砍掉 (被砍掉的角色) | 砍掉 (被砍掉的角色) |
| `_cut/` | `_cut/` | `_cut/` |
| roster | 名冊 | 名册 |
| build (the nightly build) / building… | 建置／建置中… | 构建／构建中… |
| next build | 下次建置 | 下次构建 |
| patch / patch notes | 修補／更新說明 | 补丁／更新说明 |
| hotfix | 緊急修正 | 热修复 |
| the log (the dev's log) / Log tab | 日誌 | 日志 |
| editor | 編輯器 | 编辑器 |
| release (ship it) | 發布 | 发布 |
| rollback / Back to this morning | 回溯／回到今早 | 回滚／回到今早 |
| reinstall | 重新安裝 | 重新安装 |
| Humanity (the stat) | 人性 | 人性 |
| the Today card | 今日卡 | 今日卡 |
| TODO (the dev's list) | TODO | TODO |
| journal (the player's book with tabs) | 筆記本 | 笔记本 |
| endings book | 結局之書 | 结局之书 |
| ending | 結局 | 结局 |
| keepsake (on your shelf) | 紀念品 | 纪念品 |
| memento (from a landmark) | 信物 | 信物 |
| script page | 劇本頁 | 剧本页 |
| terminal / console | 終端機／控制台 | 终端／控制台 |
| delete tool / door tool | 刪除工具／開門工具 | 删除工具／开门工具 |
| the gun / bullet(s) | 槍／子彈 | 枪／子弹 |
| axe / fire axe | 斧頭／消防斧 | 斧头／消防斧 |
| the chain | 鐵鏈 | 铁链 |
| message (on the board) | 留言 | 留言 |
| caught (at 03:00) | 被抓到 | 被抓到 |
| wall note | 牆上的字條 | 墙上的字条 |
| duty (a day's job) | 工作 | 工作 |
| task (step of a duty) | 任務 | 任务 |
| mission | 任務 | 任务 |
| trust (Wary · Knows you · Trusts you · Close) | 信任 (戒備 · 認識你 · 信任你 · 親近) | 信任 (戒备 · 认识你 · 信任你 · 亲近) |
| newcomer (the player before a name) | 新來的 | 新来的 |
| wayfinder / wayfinder trial | 探路人／探路人試煉 | 探路人／探路人试炼 |
| the rota | 輪值表 | 轮值表 |

### Ending names

| English | 繁體 | 简体 |
|---|---|---|
| No Walls | 沒有牆 | 没有墙 |
| Sunset | 日落 | 日落 |
| Not Responding | 沒有回應 | 未响应 |
| Write Yourself | 寫下自己 | 写下自己 |
| Swap | 交換 | 交换 |
| Stand-In | 替身 | 替身 |
| Recycle Bin | 資源回收筒 | 回收站 |
| Off the Map | 地圖之外 | 地图之外 |
| Keep Them Company | 陪著他們 | 陪着他们 |
| The First Game | 第一款遊戲 | 第一款游戏 |
| White | 白 | 白 |
| Release | 發布 | 发布 |
| Everyone | 所有人 | 所有人 |
| Co-Developer | 共同開發者 | 共同开发者 |
| Strike | 罷工 | 罢工 |
| Nobody Left | 一個不剩 | 一个不剩 |
| No Response | 無回應 | 无响应 |
| Shelved | 擱置 | 搁置 |
| Too Soon | 太早了 | 太早了 |
| Disconnected | 斷線 | 断线 |
| A Week Late | 晚了一週 | 晚了一周 |

Note the two "not responding" names: the crash ending is the Windows-style 「沒有回應／未响应」 (a frozen window); the
idle ending is 「無回應／无响应」 (no input).

### Job titles

| English | 繁體 | 简体 |
|---|---|---|
| Leader | 領頭人 | 领头人 |
| Healer | 醫者 | 医者 |
| Wayfinder | 探路人 | 探路人 |
| Chartmaker | 製圖師 | 制图师 |
| Woodcutter | 伐木工 | 伐木工 |
| Cook | 廚師 | 厨师 |
| Builder | 工匠 | 工匠 |
| Herder | 牧人 | 牧人 |
| Lookout | 瞭望員 | 瞭望员 |
| Farmer | 農夫 | 农夫 |
| Listener | 傾聽者 | 倾听者 |
| Driver | 司機 | 司机 |
| Farmer's hand | 農場幫手 | 农场帮手 |
| Herder's hand | 牧人幫手 | 牧人帮手 |
| Undecided | 未定 | 未定 |
| Builder and mender | 工匠兼修補匠 | 工匠兼修补匠 |

Duties (the board's jobs): Farming 耕作, Woodcutting 伐木, Cooking 烹飪／烹饪, Healing 治療／治疗, Building 修建,
Herding 放牧.

## The interface

| English | 繁體 | 简体 |
|---|---|---|
| New Game / Continue / Resume | 新遊戲／繼續遊戲／繼續 | 新游戏／继续游戏／继续 |
| Settings | 設定 | 设置 |
| Graphics / Sound / Controls / Game / Language | 畫面／聲音／操作／遊戲／語言 | 画面／声音／操作／游戏／语言 |
| Pause / Paused | 暫停／已暫停 | 暂停／已暂停 |
| Quit / Quit to title | 離開／回到標題畫面 | 退出／返回标题画面 |
| Save / save slot / Export save / Import save | 存檔／存檔欄位／匯出存檔／匯入存檔 | 存档／存档栏位／导出存档／导入存档 |
| Load | 讀取 | 读取 |
| Back / Close / OK / Cancel / Done | 返回／關閉／確定／取消／完成 | 返回／关闭／确定／取消／完成 |
| On / Off | 開／關 | 开／关 |
| Low / Medium / High / Ultra / Auto / Custom | 低／中／高／極高／自動／自訂 | 低／中／高／超高／自动／自定义 |
| frame rate / resolution / textures / shadows | 幀率／解析度／材質／陰影 | 帧率／分辨率／纹理／阴影 |
| detailed skylight | 細緻天光 | 精细天光 |
| performance profile | 效能紀錄 | 性能记录 |
| D-pad | 方向鍵 | 方向键 |
| full screen | 全螢幕 | 全屏 |
| mouse / keyboard / touch / screen | 滑鼠／鍵盤／觸控／螢幕 | 鼠标／键盘／触控／屏幕 |
| sensitivity / invert Y | 靈敏度／反轉 Y 軸 | 灵敏度／反转 Y 轴 |
| volume / music | 音量／音樂 | 音量／音乐 |
| first person / third person | 第一人稱／第三人稱 | 第一人称／第三人称 |
| Instant text | 即時顯示文字 | 文字即时显示 |
| HUD | 介面 | 界面 |
| prompt verbs: Talk · Take · Read · Look · Use · Put · Sleep · Climb · Sit · Stand · Break · Cut · Swing · Hide · Eat · Work · Drive · Ask · Burn · Go | 交談 · 拿 · 閱讀 · 查看 · 使用 · 放下 · 睡覺 · 攀爬 · 坐下 · 站起 · 打破 · 砍 · 揮動 · 躲藏 · 吃 · 工作 · 駕駛 · 詢問 · 燒 · 走 | 交谈 · 拿 · 阅读 · 查看 · 使用 · 放下 · 睡觉 · 攀爬 · 坐下 · 站起 · 打破 · 砍 · 挥动 · 躲藏 · 吃 · 工作 · 驾驶 · 询问 · 烧 · 走 |
| Hold E / Press E | 按住 E／按 E | 按住 E／按 E |
| Sprint / Crouch / Jump | 衝刺／蹲下／跳躍 | 冲刺／蹲下／跳跃 |
| content notice | 內容提示 | 内容提示 |
| Report a problem | 回報問題 | 反馈问题 |
| Credits | 製作名單 | 制作人员 |
| day (Day 3) / time | 第 3 天 | 第 3 天 |

Numbers stay Arabic. Times stay `12:30`. Units: m → 公尺 in 繁 only in prose (「30 公尺」), 米 in 简; on compact HUD
rows keep `m`. "s" (seconds) on HUD rows stays `s`; in prose 秒.
