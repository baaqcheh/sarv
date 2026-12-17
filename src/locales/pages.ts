import { defineMessages } from "./define";

// Popup, settings (options) and side panel pages.
export const pages = defineMessages(
  {
    // Shared between pages
    "pages.brand": "Sarv",
    "pages.settingsTitle": "Sarv settings",
    "pages.checkWriting": "Check my writing",
    "pages.writingSuggestions": "Writing suggestions",
    "pages.saved": "Preferences saved.",
    "pages.dictionary": "Personal dictionary",
    "pages.community": "Community",
    "pages.openSource": "Free & open source · based on grammai ↗",
    "pages.helpSetup": "Help & setup",

    // Popup
    "popup.heading": "Settings",
    "popup.allSettings": "All settings",
    "popup.dictate": "Speak instead of typing",
    "popup.dictateHelp": "Click in a text field, then press here or",
    "popup.dictateNoField":
      "First click in a text field on the page, then try again.",
    "popup.dictateUnavailable":
      "Sarv does not run on this page (Chrome's own pages, the Web Store or a PDF). Open a website instead.",
    "popup.dictateReload":
      "This page was open before Sarv was installed or updated. Press here to reload it, then click in a text field.",
    "popup.checking": "Checking",
    "popup.checkHelp": "Suggestions as you type",
    "popup.allowSite": "Allow on this website",
    "popup.findingTab": "Finding your current tab…",
    "popup.openSite": "Open a website to set its preference",
    "popup.help.correctness": "Spelling, half-spaces and grammar",
    "popup.help.clarity": "Consistent spelling and spacing",
    "popup.help.delivery": "Formal or colloquial wording",
    "popup.writingRoom": "Writing room",
    "popup.saveError": "Could not save. Try changing this setting again.",
    "popup.loadError": "Could not load preferences. Reopen Sarv to retry.",

    // Settings page
    "options.title": "Sarv — Writing preferences",
    "options.openWritingRoom": "Open writing room",
    "options.headline": "Make room for your voice.",
    "options.intro":
      "Choose how Sarv checks your writing. Changes save automatically.",
    "options.preferences": "Writing preferences",
    "options.font": "Typeface",
    "options.fontHelp":
      "The typeface of Sarv's panels and settings. Your own text keeps the website's font.",
    "options.fontSample": "Write more clearly",
    "font.estedad": "Estedad",
    "font.estedadNote": "Modern and clear (default)",
    "font.vazirmatn": "Vazirmatn",
    "font.vazirmatnNote": "Familiar and balanced",
    "font.ibmplex": "IBM Plex",
    "font.ibmplexNote": "Compact and formal",
    "font.dastkhat": "Dastkhat",
    "font.dastkhatNote": "Based on Vazirmatn",
    "font.shabnam": "Shabnam",
    "font.shabnamNote": "Light and airy",
    "font.parastoo": "Parastoo",
    "font.parastooNote": "Literary, like a book",
    "font.naskh": "Noto Naskh",
    "font.naskhNote": "Classic naskh for long reading",
    "font.system": "System font",
    "font.systemNote": "Nothing extra to load",
    "options.appearance": "Appearance",
    "options.appearanceSystem": "System",
    "options.appearanceLight": "Light",
    "options.appearanceDark": "Dark",
    "options.checkHelp": "Show suggestions in supported text fields.",
    "options.fixAsYouType": "Fix typos as I type",
    "options.fixAsYouTypeHelp":
      "When a word is finished, typos Sarv is sure of are fixed. Each fix stays marked so you can change it back.",
    "options.englishInLatin": "English words in English letters",
    "options.englishInLatinHelp":
      "English words Persian has not adopted, such as ریکامند, are written in English letters: a suggestion when typed, and directly in dictation. Words like کامپیوتر stay Persian.",
    "options.persianRegister": "Persian writing style",
    "options.persianRegisterHelp":
      "Formal or casual (colloquial) Persian. Automatic follows each text and flags casual words in formal writing.",
    "options.persianRegisterAuto": "Automatic · match the text",
    "options.persianRegisterFormal": "Formal · رسمی",
    "options.persianRegisterCasual": "Casual · محاوره",
    "options.help.correctness":
      "Spelling, half-spaces, Persian letters, punctuation and grammar.",
    "options.help.clarity": "Consistent spelling and spacing in your text.",
    "options.help.delivery":
      "Colloquial words in formal writing, following your Persian writing style.",
    "options.shortcuts": "Keyboard shortcuts",
    "options.shortcutsNote":
      "Translate and Rewrite use your selection, or the whole field. Change browser shortcuts in your browser’s extension shortcuts settings.",
    "options.shortcut.translate": "Translate",
    "options.shortcut.rewrite": "Rewrite",
    "options.shortcut.assistant": "Open assistant",
    "options.shortcut.navigate": "Next / previous correction",
    "options.shortcut.accept": "Accept correction",
    "options.shortcut.dismiss": "Dismiss correction",
    "options.shortcut.undo": "Undo Sarv edit",
    "options.shortcut.close": "Close",
    "options.ai": "Bring your own AI",
    "options.aiDescription":
      "Rewrites and translations use an AI service with your own API key, or your installed Claude Code or Codex CLI. Your selection, or the whole field without a selection, is sent to that provider. Live checking stays on device.",
    "options.aiProvider": "Rewrite provider",
    "options.aiProviderHelp":
      "Choose the AI tool for rewrites and translations.",
    "options.aiProviderAuto": "Automatic",
    "options.aiGroupHelper": "On this computer (Sarv helper)",
    "options.aiGroupApi": "Your API key",
    "options.aiOllama": "Ollama (on this computer)",
    "options.aiCustom": "Custom (OpenAI-compatible)",
    "options.aiKey": "API key",
    "options.aiKeyHelp":
      "Stored only in this browser and sent only to the provider you choose.",
    "options.aiKeyOptional":
      "Optional for this provider. Stored only in this browser.",
    "options.aiKeyGet": "Get a key ↗",
    "options.aiKeySaved": "API key saved in this browser.",
    "options.aiUrl": "API address",
    "options.aiUrlHelp":
      "Base URL of an OpenAI-compatible API, ending before /chat/completions.",
    "options.aiApiNote":
      "Requests go straight from your browser to the provider with your key; Sarv has no server. The provider's terms, privacy policy and usage limits apply.",
    "options.aiModelChoose": "Choose a model from the list, or type its ID.",
    "options.aiModelApiHelp":
      "Type a model ID, or test the connection to pick from the provider's list.",
    "options.aiApiConnected":
      "Connected to {provider}. {count} models available.",
    "options.aiApiConnectedNoList": "Connected to {provider}.",
    "options.aiApiNext": "Enter your API key, then test the connection.",
    "options.aiApiNextNoKey":
      "Test the connection to load the available models.",
    "options.aiPermissionDenied":
      "Sarv needs permission to contact {provider}. Allow it when Chrome asks, then test again.",
    "options.aiModel": "Model (optional)",
    "options.aiModelRequired": "Model",
    "options.aiModelHelp":
      "Rewrites use this model or your CLI's default. Translation uses Haiku 5.5 or GPT-6 Luna for speed and cost.",
    "options.aiModelPlaceholder": "CLI default",
    "options.aiFree":
      "Sarv is free. AI features use your own Claude Code or Codex account.",
    "options.aiSetupGuide": "Setup guide & copyable commands ↗",
    "options.aiTest": "Test AI connection",
    "options.voice": "Dictation",
    "options.voiceHelp":
      "Speak Persian and Sarv writes it into the text field. Press the microphone in Sarv's panel. Speech is turned into text on this computer by the Shenava Koochik model; your voice is never sent anywhere.",
    "options.voiceModel": "Speech model",
    "options.voiceReady": "Ready. Works offline.",
    "options.voiceMissing":
      "Not downloaded. One download of 230 MB from Hugging Face.",
    "options.voiceDownloading": "Downloading… {percent}%",
    "options.voiceFailed":
      "The download failed or did not match its fingerprint. Try again.",
    "options.voiceDownload": "Download (230 MB)",
    "options.voiceDelete": "Delete",
    "options.voiceMic": "Microphone",
    "options.voiceMicGranted": "Allowed for Sarv.",
    "options.voiceMicPrompt": "Not allowed yet. Chrome asks once.",
    "options.voiceMicDenied":
      "Blocked. Allow it from the icon in the address bar, then reload this page.",
    "options.voiceGrant": "Allow microphone",
    "options.ganjoor": "Real verses from Ganjoor",
    "options.ganjoorHelp":
      "For the poetic tone, Sarv looks up up to three key words of your text on ganjoor.net and lets the AI quote a real couplet with its poet, instead of inventing one.",
    "options.aiStatusIdle":
      "Test the connection to check whether your AI tools are available.",
    "options.aiProviderSaved":
      "Provider saved. Test the connection to check availability.",
    "options.aiChecking": "Checking your installed AI tools…",
    "options.aiTimeout":
      "The connection check timed out. Check the native bridge installation and try again.",
    "options.aiNoBridge":
      "Could not reach the local bridge. Install the Sarv native bridge, then try again.",
    "options.aiInvalidResponse":
      "The local bridge returned an invalid response. Update the bridge and try again.",
    "options.aiDetected": "{name}: detected",
    "options.aiDetectedVersion": "{name}: detected ({version})",
    "options.aiNotFound": "{name}: not found",
    "options.aiReady":
      "Connection ready. Your CLI must also be signed in; a rewrite verifies account access.",
    "options.aiInstallAny":
      "Install and sign in to Claude Code or Codex, then test again.",
    "options.aiInstallOne":
      "Install and sign in to {name}, or choose another provider.",
    "options.aiCheckFailed":
      "Could not check the AI connection. Verify the native bridge installation.",
    "options.prompts": "Your rewrite prompts",
    "options.promptsDescription":
      "Save your voice, tone or recurring instructions. Your prompts appear in every Rewrite menu.",
    "options.promptsUpdated": "Saved prompts updated.",
    "options.dictionaryDescription":
      "Add names or words you use often. Sarv will leave them as you wrote them.",
    "options.wordToAdd": "Word to add",
    "options.addWordPlaceholder": "Add a word",
    "options.addWord": "Add word",
    "options.dictionaryEmpty":
      "Your dictionary is empty. Add a name or a word to get started.",
    "options.dictionaryWords": "Dictionary words",
    "options.removeWord": "Remove {word} from dictionary",
    "options.wordRemoved": "Removed “{word}”.",
    "options.wordAdded": "Added “{word}” to your dictionary.",
    "options.oneWord": "Enter one word without spaces.",
    "options.duplicateWord": "That word is already in your dictionary.",
    "options.sites": "Paused websites",
    "options.sitesDescription":
      "Sarv stays quiet on these websites. Resume checking whenever you like.",
    "options.sitesEmpty":
      "No paused websites. You can pause any website from the Sarv popup.",
    "options.resume": "Resume checking",
    "options.resumeOn": "Resume checking on {domain}",
    "options.resumed": "Checking resumed on {domain}.",
    "options.saveError": "Could not save. Reload the page and try again.",
    "options.loadError":
      "Could not load preferences. Reload this page to retry.",
    "options.localBadge": "Local checker",
    "options.localHeading": "On-device checking. AI when you ask.",
    "options.localBody":
      "Spelling and writing checks run on your device. AI rewrites and translations use the selected provider through your installed CLI and signed-in account.",
    "options.localPrivacy":
      "Only request a rewrite or translation for text you want to send to that provider. Rewrites show a preview. Translation replaces your text directly; use Undo to restore the original.",
    "options.tryWritingRoom": "Try the writing room",
    "options.privacy": "Privacy policy",

    // Side panel
    "sidepanel.title": "Sarv writing assistant",
    "sidepanel.openSettings": "Open settings",
    "sidepanel.welcome": "A little clarity, right here.",
    "sidepanel.welcomeBody":
      "Click a text field on your current page to see writing suggestions.",
    "sidepanel.welcomeNote":
      "Spelling stays on device. Rewrites use your chosen AI provider.",
    "sidepanel.refresh": "Select the text field to refresh suggestions.",
    "sidepanel.tools": "Writing tools",
    "sidepanel.tab.suggestions": "Suggestions",
    "sidepanel.tab.rewrite": "Rewrite",
    "sidepanel.tab.translate": "Translate",
    "sidepanel.paused": "Checking is paused",
    "sidepanel.selectField": "Select a text field",
    "sidepanel.chip": "{label} {count}",
    "sidepanel.review": "Review suggestions",
    "sidepanel.count": "{count} suggestions",
    "sidepanel.limited": "Checking the first {count} characters of this field.",
    "sidepanel.checking": "Checking…",
    "sidepanel.unavailable": "Check unavailable",
    "sidepanel.none": "No suggestions",
    "sidepanel.remove": "Remove",
    "sidepanel.accept": "Accept",
    "sidepanel.dismiss": "Dismiss",
    "sidepanel.showInText": "Show in text",
    "sidepanel.addToDictionary": "＋ Add to dictionary",
    "sidepanel.addedToDictionary": "Added to your dictionary.",
    "sidepanel.why": "Why?",
    "sidepanel.checkContext": "Check context",

    // The website's shared Claude (worker/)
    "sharedAi.option":
      "Sarv's shared Claude (limited daily)",
    "sharedAi.optionHelp":
      "Without a key of your own, rewriting and translation use a Claude key that Sarv shares with everyone, up to one daily limit for all visitors together and a smaller daily share for each visitor. The text you choose to rewrite or translate goes through baaqcheh's server on Cloudflare to Anthropic. That server keeps no text. It keeps only the day's count of requests and, for each visitor, a count filed under a code made from their internet (IP) address that changes every day; the address itself is not kept.",
    "sharedAi.ownKeyWins":
      "You have added your own key, so your own key is used.",
    "sharedAi.remaining":
      "{remaining} of {limit} requests left today, for everyone together.",
    "sharedAi.remainingYours":
      "Your share today: {clientRemaining} of {clientLimit} requests left. For everyone together: {remaining} of {limit} left.",
    "sharedAi.quotaUnknown":
      "Could not check how many requests are left today.",
    "sharedAi.limitReached":
      "Today's shared Claude requests are used up, for everyone. Try again tomorrow, or add your own API key in settings.",
    "sharedAi.note":
      "With Sarv's shared Claude · {remaining} left today for everyone",
    "sharedAi.noteYours":
      "With Sarv's shared Claude · {remaining} left today for you",
    "sharedAi.clientLimit":
      "You have used your share of Sarv's shared Claude for today ({limit} requests a day for each visitor). Try again tomorrow, or add your own API key in settings.",
    "sharedAi.introTitle":
      "Sarv's shared Claude",
    "sharedAi.continue":
      "Continue",
    "sharedAi.useOwnKey":
      "Add my own key",
    "sharedAi.offline":
      "Could not reach Sarv's shared Claude. Check your internet connection and try again.",
    "sharedAi.busy":
      "Claude is busy right now. Try again in a little while.",
    "sharedAi.unavailable":
      "Sarv's shared Claude is not available right now. You can add your own API key in settings.",
    "sharedAi.tooLong":
      "The selected text is too long for the shared Claude ({max} characters at most). Select a shorter part.",
    "sharedAi.refused":
      "Claude did not rewrite this text.",
    "sharedAi.region":
      "AI services do not permit use from Iran, so Sarv's shared Claude is not available there. Checking, dictation and export still work.",
    "sharedAi.failed":
      "That did not work. Try again.",
    "sharedAi.orTurnOn":
      "Or turn on Sarv's shared Claude in settings.",
    "sharedAi.ownKeyNote":
      "With your own API key, the text you send goes from your browser straight to the service you choose here, under that service's terms; it does not pass through baaqcheh's server.",

    // The web editor, after iA Writer (app/src/main.ts)
    "view.menu": "View",
    "view.focus": "Focus",
    "view.focus.off": "Off",
    "view.focus.sentence": "Sentence",
    "view.focus.paragraph": "Paragraph",
    "view.focus.hint": "Press Esc to leave focus",
    "view.typewriter": "Typewriter scrolling",
    "view.typewriter.hint":
      "The line you write stays in the middle of the page",
    "view.showMarkdown": "Show Markdown marks",
    "view.showMarkdown.hint":
      "Marks like ## and ** show faintly beside the text.",
    "view.showAi": "Show AI-written text",
    "view.showAi.hint":
      "Text from rewriting and translation shows in a softer ink until you change it.",
    "settings.typewriterInFocus": "Turn on typewriter scrolling in focus mode",
    "stats.word": "{n} word",
    "stats.words": "{n} words",
    "stats.minutes": "{n} min read",
    "stats.underMinute": "under a minute",
    "stats.own": "{n}% your own",
    "stats.separator": " · ",
    "file.openMarkdown": "Open a Markdown file",
    "view.aiInk": "AI ink",
    "view.aiInk.spectrum": "Spectrum",
    "view.aiInk.soft": "Soft",
    "rewrite.showChanges": "Show changes",
    "bar.label": "Edit the selection",
    "bar.improve": "Improve",
    "bar.concise": "Shorter",
    "bar.formal": "Formal",
    "bar.translate": "Translate",
    "bar.translateTitle": "Translate: Persian to English, other text to Persian",
    "bar.more": "More rewrites and translations",
    "settings.nav": "Settings sections",
    "settings.look": "Look",
    "settings.check": "Checking",
    "settings.ai": "AI",
    "settings.voice": "Voice",
    "settings.docs": "Documents",
    "settings.font": "Typeface",
    "settings.theme": "Theme",
    "settings.theme.system": "Like the device",
    "settings.theme.auto": "Auto",
    "view.themeAndFont": "Theme and typeface",
    "settings.theme.light": "Light",
    "settings.theme.dark": "Dark",
    "settings.register": "Writing style",
    "settings.register.auto": "Automatic",
    "settings.register.formal": "Formal",
    "settings.register.casual": "Colloquial",
    "settings.categories": "What to check",
    "settings.all": "All settings",
    "rewrite.changed": "{n}% new",
    "preview.title": "PDF preview",
    "preview.open": "PDF preview",
    "preview.close": "Close the preview",
    "preview.save": "Save PDF",
    "preview.page": "Page",
    "preview.pages": "{n} pages",
    "preview.pageOf": "Page {n} of {total}",
    "preview.size": "Paper",
    "preview.margin": "Margins",
    "preview.margin.narrow": "Narrow",
    "preview.margin.normal": "Normal",
    "preview.margin.wide": "Wide",
    "preview.font": "Typeface",
    "preview.font.same": "As in the editor",
    "preview.textSize": "Size",
    "preview.points": "{n} pt",
    "preview.leading": "Line spacing",
    "preview.justify": "Justified",
    "preview.header": "Title atop pages",
    "preview.numbers": "Page numbers",
    "preview.saveHint": "In the print window, choose «Save as PDF».",
  },
  {
    // Shared between pages
    "pages.brand": "سرو",
    "pages.settingsTitle": "تنظیمات «سرو»",
    "pages.checkWriting": "بررسی نوشته‌هایم",
    "pages.writingSuggestions": "پیشنهادهای نگارشی",
    "pages.saved": "تنظیمات ذخیره شد.",
    "pages.dictionary": "واژه‌نامهٔ شخصی",
    "pages.community": "جامعهٔ کاربران",
    "pages.openSource": "رایگان و متن‌باز · بر پایهٔ grammai ↗",
    "pages.helpSetup": "راهنما و راه‌اندازی",
    // Same wording as category.* in assistant.ts, so labels match everywhere.

    // Popup
    "popup.heading": "تنظیمات",
    "popup.allSettings": "همهٔ تنظیمات",
    "popup.dictate": "به جای نوشتن، بگویید",
    "popup.dictateHelp":
      "در یک کادر متن کلیک کنید، سپس اینجا یا این کلیدها را بزنید:",
    "popup.dictateNoField":
      "اول در یک کادر متن در صفحه کلیک کنید و دوباره امتحان کنید.",
    "popup.dictateUnavailable":
      "«سرو» در این صفحه کار نمی‌کند (صفحه‌های خود کروم، فروشگاه وب یا فایل پی‌دی‌اف). یک وب‌سایت را باز کنید.",
    "popup.dictateReload":
      "این صفحه پیش از نصب یا به‌روزرسانی «سرو» باز شده است. اینجا را بزنید تا دوباره بارگذاری شود، سپس در یک کادر متن کلیک کنید.",
    "popup.checking": "بررسی",
    "popup.checkHelp": "پیشنهاد هم‌زمان با نوشتن",
    "popup.allowSite": "فعال در این وب‌سایت",
    "popup.findingTab": "در حال یافتن زبانهٔ فعلی…",
    "popup.openSite": "برای تنظیم، یک وب‌سایت را باز کنید",
    "popup.help.correctness": "املا، نیم‌فاصله و دستور زبان",
    "popup.help.clarity": "یکدستی املا و فاصله‌گذاری",
    "popup.help.delivery": "واژه‌های رسمی یا محاوره‌ای",
    "popup.writingRoom": "اتاق نوشتن",
    "popup.saveError": "ذخیره نشد. دوباره این تنظیم را تغییر دهید.",
    "popup.loadError": "تنظیمات بارگیری نشد. «سرو» را دوباره باز کنید.",

    // Settings page
    "options.title": "سرو — ترجیحات نوشتن",
    "options.openWritingRoom": "باز کردن اتاق نوشتن",
    "options.headline": "جایی برای صدای خودتان.",
    "options.intro":
      "انتخاب کنید «سرو» چطور نوشته‌هایتان را بررسی کند. تغییرات خودکار ذخیره می‌شوند.",
    "options.preferences": "ترجیحات نوشتن",
    "options.font": "قلم",
    "options.fontHelp":
      "قلم پنجره‌ها و تنظیمات «سرو». متن خودتان با قلم همان وب‌سایت نمایش داده می‌شود.",
    "options.fontSample": "روشن‌تر بنویسید",
    "font.estedad": "استعداد",
    "font.estedadNote": "امروزی و خوانا (پیش‌فرض)",
    "font.vazirmatn": "وزیرمتن",
    "font.vazirmatnNote": "آشنا و متعادل",
    "font.ibmplex": "پلکس",
    "font.ibmplexNote": "فشرده و رسمی",
    "font.dastkhat": "دستخط",
    "font.dastkhatNote": "بر پایهٔ وزیرمتن",
    "font.shabnam": "شبنم",
    "font.shabnamNote": "سبک و روشن",
    "font.parastoo": "پرستو",
    "font.parastooNote": "ادبی، با حال‌وهوای کتاب",
    "font.naskh": "نسخ",
    "font.naskhNote": "نسخ کلاسیک برای متن‌های بلند",
    "font.system": "قلم سیستم",
    "font.systemNote": "بدون بارگیری قلم",
    "options.appearance": "ظاهر",
    "options.appearanceSystem": "مطابق سیستم",
    "options.appearanceLight": "روشن",
    "options.appearanceDark": "تیره",
    "options.checkHelp": "نمایش پیشنهادها در کادرهای متنی پشتیبانی‌شده.",
    "options.fixAsYouType": "درست کردن غلط‌ها هنگام نوشتن",
    "options.fixAsYouTypeHelp":
      "وقتی کلمه‌ای تمام می‌شود، غلط‌هایی که «سرو» از آن‌ها مطمئن است درست می‌شوند. هر اصلاح علامت می‌خورد تا اگر خواستید برش گردانید.",
    "options.englishInLatin": "واژه‌های انگلیسی با حروف انگلیسی",
    "options.englishInLatinHelp":
      "واژه‌های انگلیسی‌ای که در فارسی جا نیفتاده‌اند، مثل ریکامند، با حروف انگلیسی نوشته می‌شوند: هنگام نوشتن به‌صورت پیشنهاد و در نوشتن با صدا به‌طور مستقیم. واژه‌هایی مثل کامپیوتر فارسی می‌مانند.",
    "options.persianRegister": "سبک نوشتن فارسی",
    "options.persianRegisterHelp":
      "فارسی رسمی یا محاوره. حالت خودکار از سبک هر متن پیروی می‌کند و واژه‌های محاوره‌ای را در نوشتهٔ رسمی نشان می‌دهد.",
    "options.persianRegisterAuto": "خودکار · مطابق متن",
    "options.persianRegisterFormal": "رسمی",
    "options.persianRegisterCasual": "محاوره",
    "options.help.correctness":
      "املا، نیم‌فاصله، حروف فارسی، نشانه‌گذاری و دستور زبان.",
    "options.help.clarity": "یکدستی املا و فاصله‌گذاری در متن.",
    "options.help.delivery":
      "واژه‌های محاوره‌ای در نوشتهٔ رسمی، مطابق سبک نوشتن فارسی شما.",
    "options.shortcuts": "میان‌برهای صفحه‌کلید",
    "options.shortcutsNote":
      "ترجمه و بازنویسی روی متن انتخاب‌شده یا کل کادر انجام می‌شوند. میان‌برهای مرورگر را در تنظیمات میان‌برهای افزونه‌های مرورگرتان تغییر دهید.",
    "options.shortcut.translate": "ترجمه",
    "options.shortcut.rewrite": "بازنویسی",
    "options.shortcut.assistant": "باز کردن دستیار",
    "options.shortcut.navigate": "اصلاح بعدی / قبلی",
    "options.shortcut.accept": "پذیرفتن اصلاح",
    "options.shortcut.dismiss": "رد کردن اصلاح",
    "options.shortcut.undo": "واگرد ویرایش «سرو»",
    "options.shortcut.close": "بستن",
    "options.ai": "هوش مصنوعی خودتان",
    "options.aiDescription":
      "بازنویسی و ترجمه از یک سرویس هوش مصنوعی با کلید API خودتان، یا از Claude Code یا Codex نصب‌شده استفاده می‌کنند. متن انتخاب‌شده، یا اگر چیزی انتخاب نشده باشد کل کادر، برای همان ارائه‌دهنده فرستاده می‌شود. بررسی زنده روی دستگاه شما انجام می‌شود.",
    "options.aiProvider": "ارائه‌دهندهٔ بازنویسی",
    "options.aiProviderHelp":
      "ابزار هوش مصنوعی را برای بازنویسی و ترجمه انتخاب کنید.",
    "options.aiProviderAuto": "خودکار",
    "options.aiGroupHelper": "روی همین رایانه (برنامهٔ کمکی «سرو»)",
    "options.aiGroupApi": "کلید API خودتان",
    "options.aiOllama": "Ollama (روی همین رایانه)",
    "options.aiCustom": "سفارشی (سازگار با OpenAI)",
    "options.aiKey": "کلید API",
    "options.aiKeyHelp":
      "فقط در همین مرورگر ذخیره می‌شود و فقط برای ارائه‌دهندهٔ انتخابی شما فرستاده می‌شود.",
    "options.aiKeyOptional":
      "برای این ارائه‌دهنده اختیاری است. فقط در همین مرورگر ذخیره می‌شود.",
    "options.aiKeyGet": "دریافت کلید ↖",
    "options.aiKeySaved": "کلید API در همین مرورگر ذخیره شد.",
    "options.aiUrl": "نشانی API",
    "options.aiUrlHelp":
      "نشانی پایهٔ یک API سازگار با OpenAI، پیش از ‎/chat/completions.",
    "options.aiApiNote":
      "درخواست‌ها با کلید شما مستقیم از مرورگر به ارائه‌دهنده می‌روند؛ «سرو» سروری ندارد. شرایط، سیاست حریم خصوصی و محدودیت‌های ارائه‌دهنده اعمال می‌شود.",
    "options.aiModelChoose":
      "مدلی را از فهرست انتخاب کنید یا شناسه‌اش را بنویسید.",
    "options.aiModelApiHelp":
      "شناسهٔ مدل را بنویسید، یا اتصال را آزمایش کنید تا از فهرست ارائه‌دهنده انتخاب کنید.",
    "options.aiApiConnected": "به {provider} وصل شد. {count} مدل در دسترس است.",
    "options.aiApiConnectedNoList": "به {provider} وصل شد.",
    "options.aiApiNext":
      "کلید API خود را وارد کنید و سپس اتصال را آزمایش کنید.",
    "options.aiApiNextNoKey":
      "اتصال را آزمایش کنید تا مدل‌های در دسترس بارگذاری شوند.",
    "options.aiPermissionDenied":
      "«سرو» برای ارتباط با {provider} به اجازه نیاز دارد. وقتی Chrome پرسید اجازه دهید و دوباره آزمایش کنید.",
    "options.aiModel": "مدل (اختیاری)",
    "options.aiModelRequired": "مدل",
    "options.aiModelHelp":
      "بازنویسی از این مدل یا مدل پیش‌فرض CLI شما استفاده می‌کند. ترجمه برای سرعت و هزینهٔ کمتر از Haiku 5.5 یا GPT-6 Luna استفاده می‌کند.",
    "options.aiModelPlaceholder": "پیش‌فرض CLI",
    "options.aiFree":
      "«سرو» رایگان است. قابلیت‌های هوش مصنوعی از حساب Claude Code یا Codex خودتان استفاده می‌کنند.",
    "options.aiSetupGuide": "راهنمای راه‌اندازی و فرمان‌های آمادهٔ کپی ↗",
    "options.aiTest": "آزمایش اتصال هوش مصنوعی",
    "options.voice": "گفتار به نوشتار",
    "options.voiceHelp":
      "فارسی بگویید تا «سرو» آن را در کادر متن بنویسد. در پنجرهٔ «سرو» روی میکروفون بزنید. صدای شما روی همین رایانه با مدل «شنوا کوچیک» به متن تبدیل می‌شود و به جایی فرستاده نمی‌شود.",
    "options.voiceModel": "مدل گفتاری",
    "options.voiceReady": "آماده است و بدون اینترنت کار می‌کند.",
    "options.voiceMissing":
      "بارگیری نشده است. یک بار ۲۳۰ مگابایت از هاگینگ‌فیس.",
    "options.voiceDownloading": "در حال بارگیری… {percent}٪",
    "options.voiceFailed":
      "بارگیری نشد یا با اثر انگشت مدل جور نبود. دوباره امتحان کنید.",
    "options.voiceDownload": "بارگیری (۲۳۰ مگابایت)",
    "options.voiceDelete": "حذف",
    "options.voiceMic": "میکروفون",
    "options.voiceMicGranted": "برای «سرو» مجاز است.",
    "options.voiceMicPrompt": "هنوز اجازه داده نشده است. کروم یک بار می‌پرسد.",
    "options.voiceMicDenied":
      "بسته است. از نماد نوار نشانی اجازه بدهید و این صفحه را دوباره بارگذاری کنید.",
    "options.voiceGrant": "اجازهٔ میکروفون",
    "options.ganjoor": "شعر واقعی از گنجور",
    "options.ganjoorHelp":
      "در لحن ادبی و شاعرانه، «سرو» حداکثر سه واژهٔ کلیدی متن شما را در کتابخانهٔ شعر گنجور جستجو می‌کند تا هوش مصنوعی به جای ساختن شعر، بیتی واقعی را با نام شاعرش بیاورد.",
    "options.aiStatusIdle":
      "اتصال را آزمایش کنید تا ببینید ابزارهای هوش مصنوعی‌تان در دسترس‌اند یا نه.",
    "options.aiProviderSaved":
      "ارائه‌دهنده ذخیره شد. برای اطمینان از در دسترس بودن، اتصال را آزمایش کنید.",
    "options.aiChecking": "در حال بررسی ابزارهای هوش مصنوعی نصب‌شده…",
    "options.aiTimeout":
      "زمان بررسی اتصال تمام شد. نصب پل محلی (native bridge) را بررسی کنید و دوباره امتحان کنید.",
    "options.aiNoBridge":
      "به پل محلی دسترسی نیست. پل محلی «سرو» را نصب کنید و دوباره امتحان کنید.",
    "options.aiInvalidResponse":
      "پاسخ پل محلی نامعتبر بود. پل را به‌روزرسانی کنید و دوباره امتحان کنید.",
    "options.aiDetected": "{name}: پیدا شد",
    "options.aiDetectedVersion": "{name}: پیدا شد ({version})",
    "options.aiNotFound": "{name}: پیدا نشد",
    "options.aiReady":
      "اتصال آماده است. باید در CLI هم وارد حساب شده باشید؛ اولین بازنویسی دسترسی حساب را بررسی می‌کند.",
    "options.aiInstallAny":
      "Claude Code یا Codex را نصب کنید و وارد حساب شوید، سپس دوباره آزمایش کنید.",
    "options.aiInstallOne":
      "{name} را نصب کنید و وارد حساب شوید، یا ارائه‌دهندهٔ دیگری انتخاب کنید.",
    "options.aiCheckFailed":
      "بررسی اتصال هوش مصنوعی ممکن نشد. نصب پل محلی را بررسی کنید.",
    "options.prompts": "دستورهای بازنویسی شما",
    "options.promptsDescription":
      "صدا، لحن یا دستورهای همیشگی‌تان را ذخیره کنید. دستورهای شما در همهٔ منوهای بازنویسی نمایش داده می‌شوند.",
    "options.promptsUpdated": "دستورهای ذخیره‌شده به‌روز شد.",
    "options.dictionaryDescription":
      "نام‌ها یا واژه‌هایی را که زیاد به کار می‌برید اضافه کنید. «سرو» آن‌ها را همان‌طور که نوشته‌اید نگه می‌دارد.",
    "options.wordToAdd": "واژهٔ تازه",
    "options.addWordPlaceholder": "یک واژه بنویسید",
    "options.addWord": "افزودن واژه",
    "options.dictionaryEmpty":
      "واژه‌نامهٔ شما خالی است. برای شروع، یک نام یا واژه اضافه کنید.",
    "options.dictionaryWords": "واژه‌های واژه‌نامه",
    "options.removeWord": "حذف {word} از واژه‌نامه",
    "options.wordRemoved": "«{word}» حذف شد.",
    "options.wordAdded": "«{word}» به واژه‌نامهٔ شما افزوده شد.",
    "options.oneWord": "فقط یک واژه، بدون فاصله، وارد کنید.",
    "options.duplicateWord": "این واژه از قبل در واژه‌نامهٔ شما هست.",
    "options.sites": "وب‌سایت‌های متوقف‌شده",
    "options.sitesDescription":
      "«سرو» در این وب‌سایت‌ها ساکت می‌ماند. هر وقت خواستید، بررسی را از سر بگیرید.",
    "options.sitesEmpty":
      "هیچ وب‌سایتی متوقف نشده است. می‌توانید بررسی هر وب‌سایتی را از پنجرهٔ کوچک «سرو» متوقف کنید.",
    "options.resume": "ازسرگیری بررسی",
    "options.resumeOn": "ازسرگیری بررسی در {domain}",
    "options.resumed": "بررسی در {domain} از سر گرفته شد.",
    "options.saveError":
      "ذخیره نشد. صفحه را دوباره بارگیری کنید و باز امتحان کنید.",
    "options.loadError":
      "تنظیمات بارگیری نشد. برای تلاش دوباره، صفحه را دوباره بارگیری کنید.",
    "options.localBadge": "بررسی محلی",
    "options.localHeading": "بررسی روی دستگاه. هوش مصنوعی هر وقت بخواهید.",
    "options.localBody":
      "بررسی املا و نگارش روی دستگاه شما انجام می‌شود. بازنویسی و ترجمه با هوش مصنوعی از طریق CLI نصب‌شده و حساب واردشده‌تان، با ارائه‌دهندهٔ انتخاب‌شده انجام می‌شود.",
    "options.localPrivacy":
      "فقط برای متنی بازنویسی یا ترجمه بخواهید که مایلید برای آن ارائه‌دهنده فرستاده شود. بازنویسی پیش‌نمایش دارد. ترجمه مستقیماً جایگزین متن شما می‌شود؛ برای بازگرداندن متن اصلی از «واگرد» استفاده کنید.",
    "options.tryWritingRoom": "اتاق نوشتن را امتحان کنید",
    "options.privacy": "سیاست حریم خصوصی",

    // Side panel
    "sidepanel.title": "دستیار نوشتن «سرو»",
    "sidepanel.openSettings": "باز کردن تنظیمات",
    "sidepanel.welcome": "کمی وضوح، همین‌جا.",
    "sidepanel.welcomeBody":
      "برای دیدن پیشنهادهای نگارشی، روی یک کادر متنی در صفحهٔ فعلی کلیک کنید.",
    "sidepanel.welcomeNote":
      "بررسی املا روی دستگاه انجام می‌شود. بازنویسی از ارائه‌دهندهٔ هوش مصنوعی انتخابی شما استفاده می‌کند.",
    "sidepanel.refresh": "برای تازه شدن پیشنهادها، کادر متنی را انتخاب کنید.",
    "sidepanel.tools": "ابزارهای نوشتن",
    "sidepanel.tab.suggestions": "پیشنهادها",
    "sidepanel.tab.rewrite": "بازنویسی",
    "sidepanel.tab.translate": "ترجمه",
    "sidepanel.paused": "بررسی متوقف است",
    "sidepanel.selectField": "یک کادر متنی انتخاب کنید",
    "sidepanel.chip": "{label} {count}",
    "sidepanel.review": "بازبینی پیشنهادها",
    "sidepanel.count": "{count} پیشنهاد",
    "sidepanel.limited": "فقط {count} نویسهٔ اول این کادر بررسی می‌شود.",
    "sidepanel.checking": "در حال بررسی…",
    "sidepanel.unavailable": "بررسی در دسترس نیست",
    "sidepanel.none": "پیشنهادی نیست",
    "sidepanel.remove": "حذف",
    "sidepanel.accept": "پذیرفتن",
    "sidepanel.dismiss": "رد کردن",
    "sidepanel.showInText": "نمایش در متن",
    "sidepanel.addToDictionary": "＋ افزودن به واژه‌نامه",
    "sidepanel.addedToDictionary": "به واژه‌نامهٔ شما افزوده شد.",
    "sidepanel.why": "چرا؟",
    "sidepanel.checkContext": "بررسی با توجه به بافت",

    // The website's shared Claude (worker/)
    "sharedAi.option":
      "Claude مشترک «سرو» (سهم روزانهٔ محدود)",
    "sharedAi.optionHelp":
      "بدون کلید خودتان، بازنویسی و ترجمه با یک کلید Claude انجام می‌شود که «سرو» با همه به اشتراک گذاشته است، تا یک سقف روزانه برای همهٔ کاربران با هم و سهم روزانهٔ کوچک‌تری برای هر نفر. متنی که برای بازنویسی یا ترجمه انتخاب می‌کنید از سرور «باغچه» روی Cloudflare به Anthropic می‌رود. این سرور هیچ متنی را نگه نمی‌دارد. فقط شمار درخواست‌های هر روز را نگه می‌دارد و برای هر نفر شماری با کدی که از نشانی اینترنتی (IP) او ساخته می‌شود و هر روز عوض می‌شود؛ خود نشانی نگه داشته نمی‌شود.",
    "sharedAi.ownKeyWins":
      "کلید خودتان را گذاشته‌اید، پس از کلید خودتان استفاده می‌شود.",
    "sharedAi.remaining":
      "امروز {remaining} درخواست از {limit} درخواست برای همه باقی مانده است.",
    "sharedAi.remainingYours":
      "سهم امروز شما: {clientRemaining} درخواست از {clientLimit} درخواست باقی مانده است. برای همه با هم: {remaining} درخواست از {limit} درخواست.",
    "sharedAi.quotaUnknown":
      "معلوم نشد امروز چند درخواست باقی مانده است.",
    "sharedAi.limitReached":
      "سهم امروز Claude مشترک «سرو» برای همه تمام شده است. فردا دوباره امتحان کنید، یا در تنظیمات کلید API خودتان را بگذارید.",
    "sharedAi.note":
      "با Claude مشترک «سرو» · امروز {remaining} درخواست دیگر برای همه",
    "sharedAi.noteYours":
      "با Claude مشترک «سرو» · امروز {remaining} درخواست دیگر برای شما",
    "sharedAi.clientLimit":
      "سهم امروز شما از Claude مشترک «سرو» تمام شده است (هر نفر {limit} درخواست در روز). فردا دوباره امتحان کنید، یا در تنظیمات کلید API خودتان را بگذارید.",
    "sharedAi.introTitle":
      "Claude مشترک «سرو»",
    "sharedAi.continue":
      "ادامه",
    "sharedAi.useOwnKey":
      "کلید خودم را می‌گذارم",
    "sharedAi.offline":
      "به Claude مشترک «سرو» وصل نشد. اتصال اینترنت را بررسی کنید و دوباره امتحان کنید.",
    "sharedAi.busy":
      "Claude الان شلوغ است. کمی بعد دوباره امتحان کنید.",
    "sharedAi.unavailable":
      "Claude مشترک «سرو» الان در دسترس نیست. می‌توانید در تنظیمات کلید API خودتان را بگذارید.",
    "sharedAi.tooLong":
      "متن انتخاب‌شده برای Claude مشترک خیلی بلند است (حداکثر {max} نویسه). بخش کوتاه‌تری را انتخاب کنید.",
    "sharedAi.refused":
      "Claude این متن را بازنویسی نکرد.",
    "sharedAi.region":
      "سرویس‌های هوش مصنوعی استفاده از ایران را مجاز نمی‌دانند، پس Claude مشترک «سرو» در ایران در دسترس نیست. بررسی متن، نوشتن با صدا و خروجی گرفتن کار می‌کنند.",
    "sharedAi.failed":
      "کار انجام نشد. دوباره امتحان کنید.",
    "sharedAi.orTurnOn":
      "یا Claude مشترک «سرو» را در تنظیمات روشن کنید.",
    "sharedAi.ownKeyNote":
      "با کلید API خودتان، متنی که می‌فرستید از مرورگر شما مستقیم به سرویسی می‌رود که این‌جا انتخاب می‌کنید و تابع شرایط همان سرویس است؛ در این حالت متن از سرور «باغچه» نمی‌گذرد.",

    // The web editor, after iA Writer (app/src/main.ts)
    "view.menu": "نمایش",
    "view.focus": "تمرکز",
    "view.focus.off": "خاموش",
    "view.focus.sentence": "جمله",
    "view.focus.paragraph": "بند",
    "view.focus.hint": "برای بیرون آمدن از تمرکز Esc را بزنید",
    "view.typewriter": "ماشین تحریر",
    "view.typewriter.hint": "سطری که می‌نویسید در میانهٔ صفحه می‌ماند",
    "view.showMarkdown": "نمایش نشانه‌های مارک‌داون",
    "view.showMarkdown.hint":
      "نشانه‌هایی مثل ## و ** کم‌رنگ کنار متن دیده می‌شوند.",
    "view.showAi": "نمایش نوشتهٔ هوش مصنوعی",
    "view.showAi.hint":
      "متنِ بازنویسی و ترجمه کم‌رنگ‌تر دیده می‌شود تا وقتی تغییرش نداده‌اید.",
    "settings.typewriterInFocus": "در حالت تمرکز، ماشین تحریر هم روشن شود",
    "stats.word": "{n} واژه",
    "stats.words": "{n} واژه",
    "stats.minutes": "{n} دقیقه مطالعه",
    "stats.underMinute": "کمتر از یک دقیقه",
    "stats.own": "{n}٪ نوشتهٔ خودتان",
    // Not «·»: beside Persian digits it reads as a zero («۰»).
    "stats.separator": "، ",
    "file.openMarkdown": "باز کردن فایل مارک‌داون",
    "view.aiInk": "رنگ نوشتهٔ هوش مصنوعی",
    "view.aiInk.spectrum": "طیف",
    "view.aiInk.soft": "کم‌رنگ",
    "rewrite.showChanges": "نمایش تغییرها",
    "bar.label": "ویرایش متن انتخاب‌شده",
    "bar.improve": "بهتر کن",
    "bar.concise": "کوتاه‌تر",
    "bar.formal": "رسمی‌تر",
    "bar.translate": "ترجمه",
    "bar.translateTitle": "ترجمه: فارسی به انگلیسی، متن دیگر به فارسی",
    "bar.more": "بازنویسی‌ها و ترجمه‌های دیگر",
    "settings.nav": "بخش‌های تنظیمات",
    "settings.look": "نمایش",
    "settings.check": "بررسی متن",
    "settings.ai": "هوش مصنوعی",
    "settings.voice": "صدا",
    "settings.docs": "نوشته‌ها",
    "settings.font": "قلم",
    "settings.theme": "پوسته",
    "settings.theme.system": "مانند دستگاه",
    "settings.theme.auto": "خودکار",
    "view.themeAndFont": "پوسته و قلم",
    "settings.theme.light": "روشن",
    "settings.theme.dark": "تیره",
    "settings.register": "سبک نوشتن",
    "settings.register.auto": "خودکار",
    "settings.register.formal": "رسمی",
    "settings.register.casual": "محاوره",
    "settings.categories": "چه چیزهایی بررسی شود",
    "settings.all": "همهٔ تنظیمات",
    "rewrite.changed": "{n}٪ تازه",
    "preview.title": "پیش‌نمایش PDF",
    "preview.open": "پیش‌نمایش PDF",
    "preview.close": "بستن پیش‌نمایش",
    "preview.save": "ذخیرهٔ PDF",
    "preview.page": "صفحه",
    "preview.pages": "{n} صفحه",
    "preview.pageOf": "صفحهٔ {n} از {total}",
    "preview.size": "کاغذ",
    "preview.margin": "حاشیه",
    "preview.margin.narrow": "باریک",
    "preview.margin.normal": "معمولی",
    "preview.margin.wide": "پهن",
    "preview.font": "قلم",
    "preview.font.same": "همان قلم ویرایشگر",
    "preview.textSize": "اندازه",
    "preview.points": "{n} پوینت",
    "preview.leading": "فاصلهٔ سطرها",
    "preview.justify": "تراز دوطرفه",
    "preview.header": "عنوان بالای صفحه‌ها",
    "preview.numbers": "شمارهٔ صفحه",
    "preview.saveHint": "در پنجرهٔ چاپ، «ذخیره به‌صورت PDF» را انتخاب کنید.",
  },
);
