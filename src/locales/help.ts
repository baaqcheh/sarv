import { defineMessages } from "./define";

// Help & setup page (public/help.html, src/help.ts). Shell commands, paths,
// product names and keyboard keys stay untranslated.
export const help = defineMessages(
  {
    "help.title": "Help · Dast",
    "help.brand": "Dast",
    "help.nav.settings": "Settings",

    "help.intro.eyebrow": "Free. Private. Ready to write.",
    "help.intro.heading": "Install. Start writing.",
    "help.intro.body":
      "Persian spelling and grammar run directly in Dast, formal or colloquial, with English words written in either alphabet. Open a text field and start writing. No account or extra installation needed.",
    "help.intro.tryDemo": "Try the writing room",

    "help.checking.heading": "Your checker is already included.",
    "help.checking.body":
      "Dast checks your Persian as you write and follows your Persian writing style: formal, colloquial or automatic. Corrections appear as underlines; click a marked word to review it. Checking stays on your device and works offline.",
    "help.checking.persianNote":
      "The Persian checker may take a few seconds to prepare the first time you write in Persian.",
    "help.checking.accuracy":
      "How accurate is it? On a fixed test of 100 real Persian texts, this version catches 50% of the mistakes, and 64% of what it marks is a real mistake (accuracy 56%). Each version's numbers are published with its source code, along with the test.",

    "help.ai.summary": "Your AI",
    "help.ai.summaryNote": "Optional · Rewrite, translate & context",
    "help.api.heading": "Easiest: use an API key",
    "help.api.body":
      "Choose OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, Groq, Mistral, Ollama or any OpenAI-compatible service under Settings → Bring your own AI, paste your key and test the connection. No helper or terminal is needed, and it works on every desktop system.",
    "help.api.ollamaBefore": "For Ollama, start it with",
    "help.api.ollamaAfter": "so it accepts requests from browser extensions.",
    "help.api.link": "Open AI settings",
    "help.api.helperIntro":
      "Or use Claude Code or Codex through the Dast helper (macOS):",
    "help.ai.intro":
      "Only AI features use the setup below. Your spelling and grammar checker is ready without it. Your provider’s access requirements and usage limits apply.",
    "help.ai.providerGroup": "AI provider",

    "help.verify.heading": "Your AI connection",
    "help.verify.initial": "Checking your local AI connection…",
    "help.verify.check": "Check connection",
    "help.verify.noteStart":
      "The check detects installed CLIs. A rewrite verifies sign-in and model access. Choose a provider in",
    "help.verify.settingsLink": "AI settings",
    "help.verify.noteMiddle": ", then",
    "help.verify.demoLink": "try the writing room",
    "help.verify.noteEnd": ".",

    "help.platform.supported":
      "The optional AI helper currently supports Chrome and Helium on macOS.",
    "help.platform.unsupported":
      "The optional AI helper currently supports macOS. Persian spelling and grammar work here directly in the extension.",
    "help.setup.show": "Show setup instructions",
    "help.setup.hide": "Hide setup instructions",

    "help.copy": "Copy",
    "help.copy.copied": "Copied",
    "help.copy.select": "Select text",
    "help.copy.done": "Command copied. Paste it into Terminal to run it.",
    "help.copy.blocked":
      "Copy was blocked. The command is selected; press Command+C to copy it.",

    "help.prepare.heading": "Prepare your Mac",
    "help.prepare.body":
      "The helper needs Node.js 22 or newer. Already have it? Skip this step.",
    "help.prepare.copyLabel": "Copy Node installation command",
    "help.prepare.noteStart": "This command uses",
    "help.prepare.noteMiddle": ". You can also",
    "help.prepare.nodeLink": "install Node.js directly",
    "help.prepare.noteEnd": ".",

    "help.provider.heading": "Install or sign in to your AI",
    "help.provider.body":
      "Complete this step only if your selected CLI is missing or needs sign-in. Check the connection again afterwards. If a newly installed CLI is still not found, open setup instructions and run the helper command to register its location.",
    "help.provider.copyLabel": "Copy AI installation and sign-in commands",
    "help.provider.note":
      "Paste into Terminal and complete sign-in in your browser.",
    "help.provider.docs": "Official setup instructions ↗",

    "help.helper.heading": "Connect your local AI once",
    "help.helper.body":
      "This one-time helper connects Dast to your local Codex or Claude Code CLI for AI actions only. Download the ZIP to Downloads, then run the command below.",
    "help.helper.download": "Download helper",
    "help.helper.copyLabel": "Copy Dast helper installation command",
    "help.helper.note":
      "Already connected? No reinstall is needed for normal extension updates. Use these instructions only to install, repair or update the AI helper. If the ZIP was saved elsewhere, adjust its path.",

    "help.trouble.heading": "Need a hand?",
    "help.trouble.notFound.summary": "“Command not found”",
    "help.trouble.notFound.body":
      "Open a new Terminal window after installing Node.js or your CLI. Follow the provider’s official instructions to add it to PATH if necessary. Then run the helper installation command again.",
    "help.trouble.notConnected.summary": "“Local helper is not connected”",
    "help.trouble.notConnected.body":
      "Download the current helper and run step 3 from this page. Its command contains the ID of the extension you are using, so a Store installation and a development installation can need different registrations.",
    "help.trouble.rewrites.summary": "The CLI is found, but rewrites fail",
    "help.trouble.rewrites.body":
      "Sign in again using the command in step 2 and check your provider’s account limits. Dast uses that account; it does not include an AI subscription. If an optional model is set in AI settings, clear it to use the CLI’s default for rewrites.",
    "help.trouble.platform.summary": "I’m on Windows or Linux",
    "help.trouble.platform.body":
      "The optional AI helper installer currently supports macOS. Persian checking works directly in the extension on all supported desktop systems, and AI features work anywhere with your own API key.",

    "help.aside.heading": "Your writing stays local.",
    "help.aside.local":
      "Spelling and grammar checks run in your browser. Your text is not sent to a server for checking.",
    "help.aside.ai":
      "Requested AI actions send the selected passage—or the whole active field without a selection—to your chosen provider. Ordinary grammar checking stays on your device.",
    "help.aside.privacy": "Privacy policy",
    "help.aside.licenses": "Grammar engines & open-source notices",

    "help.status.checking": "Checking your local helper…",
    "help.status.timeout": "The check timed out. Run step 3 again, then retry.",
    "help.status.notConnected":
      "The helper is not connected. Complete step 3, then retry.",
    "help.status.invalid":
      "The AI helper returned an invalid status. Check again or open setup instructions.",
    "help.status.connected": "Helper connected.",
    "help.status.found": "{name}: found",
    "help.status.notFound": "{name}: not found",
    "help.status.signInNote": "A rewrite checks sign-in and account access.",
    "help.status.failed": "Connection check failed. Try again.",
    "help.status.saveFailed":
      "Could not save the provider. Select it in AI settings.",
  },
  {
    "help.title": "راهنما · دست",
    "help.brand": "دست",
    "help.nav.settings": "تنظیمات",

    "help.intro.eyebrow": "رایگان. خصوصی. آمادهٔ نوشتن.",
    "help.intro.heading": "نصب کنید. بنویسید.",
    "help.intro.body":
      "بررسی املا و دستور زبان فارسی، رسمی یا محاوره، مستقیماً در «دست» انجام می‌شود؛ واژه‌های انگلیسی هم، با حروف لاتین یا فارسی، مشکلی ندارند. یک کادر متن باز کنید و بنویسید. به حساب کاربری یا نصب اضافه نیازی نیست.",
    "help.intro.tryDemo": "اتاق نوشتن را امتحان کنید",

    "help.checking.heading": "غلط‌یاب شما از پیش آماده است.",
    "help.checking.body":
      "«دست» فارسی شما را هنگام نوشتن بررسی می‌کند و از سبک نوشتن فارسی‌تان پیروی می‌کند: رسمی، محاوره یا خودکار. پیشنهادها با زیرخط نشان داده می‌شوند؛ برای دیدن هر پیشنهاد روی واژهٔ علامت‌خورده کلیک کنید. بررسی روی دستگاه خودتان و بدون اینترنت انجام می‌شود.",
    "help.checking.persianNote":
      "نخستین باری که فارسی می‌نویسید، آماده شدن غلط‌یاب فارسی ممکن است چند ثانیه طول بکشد.",
    "help.checking.accuracy":
      "دقتش چقدر است؟ در آزمونی ثابت با ۱۰۰ متن واقعی فارسی، این نسخه ۵۰٪ غلط‌ها را پیدا می‌کند و ۶۴٪ آنچه علامت می‌زند واقعاً غلط است (دقت کلی ۵۶٪). عدد هر نسخه، همراه با خود آزمون، با کد منبع آن منتشر می‌شود.",

    "help.ai.summary": "هوش مصنوعی شما",
    "help.ai.summaryNote": "اختیاری · بازنویسی، ترجمه و بررسی بافت",
    "help.api.heading": "ساده‌ترین راه: کلید API",
    "help.api.body":
      "در تنظیمات ← هوش مصنوعی خودتان، OpenAI، Anthropic، Google Gemini، DeepSeek، OpenRouter، Groq، Mistral، Ollama یا هر سرویس سازگار با OpenAI را انتخاب کنید، کلیدتان را وارد کنید و اتصال را آزمایش کنید. به برنامهٔ کمکی یا ترمینال نیازی نیست و روی همهٔ سیستم‌های رومیزی کار می‌کند.",
    "help.api.ollamaBefore": "برای Ollama، آن را با",
    "help.api.ollamaAfter": "اجرا کنید تا درخواست افزونه‌های مرورگر را بپذیرد.",
    "help.api.link": "باز کردن تنظیمات هوش مصنوعی",
    "help.api.helperIntro":
      "یا از Claude Code یا Codex از طریق برنامهٔ کمکی «دست» (macOS) استفاده کنید:",
    "help.ai.intro":
      "تنها قابلیت‌های هوش مصنوعی به راه‌اندازی زیر نیاز دارند؛ غلط‌یاب املا و دستور زبان بدون آن هم آماده است. شرایط دسترسی و محدودیت‌های مصرف ارائه‌دهندهٔ شما اعمال می‌شود.",
    "help.ai.providerGroup": "ارائه‌دهندهٔ هوش مصنوعی",

    "help.verify.heading": "اتصال هوش مصنوعی شما",
    "help.verify.initial": "در حال بررسی اتصال هوش مصنوعی محلی…",
    "help.verify.check": "بررسی اتصال",
    "help.verify.noteStart":
      "این بررسی CLIهای نصب‌شده را شناسایی می‌کند و ورود به حساب و دسترسی به مدل با نخستین بازنویسی سنجیده می‌شود. ارائه‌دهنده را در",
    "help.verify.settingsLink": "تنظیمات هوش مصنوعی",
    "help.verify.noteMiddle": " انتخاب کنید، سپس",
    "help.verify.demoLink": "اتاق نوشتن را امتحان کنید",
    "help.verify.noteEnd": ".",

    "help.platform.supported":
      "برنامهٔ کمکی اختیاری هوش مصنوعی فعلاً از Chrome و Helium در macOS پشتیبانی می‌کند.",
    "help.platform.unsupported":
      "برنامهٔ کمکی اختیاری هوش مصنوعی فعلاً فقط از macOS پشتیبانی می‌کند. بررسی املا و دستور زبان فارسی مستقیماً در خود افزونه کار می‌کند.",
    "help.setup.show": "نمایش راهنمای راه‌اندازی",
    "help.setup.hide": "پنهان کردن راهنمای راه‌اندازی",

    "help.copy": "کپی",
    "help.copy.copied": "کپی شد",
    "help.copy.select": "انتخاب متن",
    "help.copy.done": "فرمان کپی شد. برای اجرا، آن را در Terminal بچسبانید.",
    "help.copy.blocked":
      "کپی مسدود شد. فرمان انتخاب شده است؛ برای کپی، Command+C را بزنید.",

    "help.prepare.heading": "مک خود را آماده کنید",
    "help.prepare.body":
      "برنامهٔ کمکی به Node.js نسخهٔ ۲۲ یا جدیدتر نیاز دارد. اگر آن را دارید، از این مرحله بگذرید.",
    "help.prepare.copyLabel": "کپی فرمان نصب Node",
    "help.prepare.noteStart": "این فرمان از",
    "help.prepare.noteMiddle": " استفاده می‌کند. همچنین می‌توانید",
    "help.prepare.nodeLink": "Node.js را مستقیماً نصب کنید",
    "help.prepare.noteEnd": ".",

    "help.provider.heading": "هوش مصنوعی خود را نصب کنید یا وارد حساب شوید",
    "help.provider.body":
      "این مرحله را فقط وقتی انجام دهید که CLI انتخاب‌شده نصب نیست یا باید وارد حساب شوید. پس از آن، اتصال را دوباره بررسی کنید. اگر CLI تازه‌نصب‌شده باز هم پیدا نشد، راهنمای راه‌اندازی را باز کنید و فرمان برنامهٔ کمکی را اجرا کنید تا محل آن ثبت شود.",
    "help.provider.copyLabel": "کپی فرمان‌های نصب و ورود هوش مصنوعی",
    "help.provider.note":
      "آن را در Terminal بچسبانید و ورود به حساب را در مرورگر کامل کنید.",
    "help.provider.docs": "راهنمای رسمی راه‌اندازی ↖",

    "help.helper.heading": "هوش مصنوعی محلی خود را یک بار متصل کنید",
    "help.helper.body":
      "این برنامهٔ کمکی یک‌باره، «دست» را فقط برای کارهای هوش مصنوعی به CLI محلی Codex یا Claude Code متصل می‌کند. فایل ZIP را در پوشهٔ Downloads بارگیری کنید، سپس فرمان زیر را اجرا کنید.",
    "help.helper.download": "بارگیری برنامهٔ کمکی",
    "help.helper.copyLabel": "کپی فرمان نصب برنامهٔ کمکی «دست»",
    "help.helper.note":
      "قبلاً متصل شده‌اید؟ برای به‌روزرسانی‌های معمول افزونه نیازی به نصب دوباره نیست. این راهنما فقط برای نصب، تعمیر یا به‌روزرسانی برنامهٔ کمکی هوش مصنوعی است. اگر فایل ZIP جای دیگری ذخیره شده، مسیر آن را در فرمان اصلاح کنید.",

    "help.trouble.heading": "کمک لازم دارید؟",
    "help.trouble.notFound.summary": "خطای «command not found»",
    "help.trouble.notFound.body":
      "پس از نصب Node.js یا CLI، یک پنجرهٔ تازهٔ Terminal باز کنید. در صورت نیاز، طبق راهنمای رسمی ارائه‌دهنده آن را به PATH اضافه کنید. سپس فرمان نصب برنامهٔ کمکی را دوباره اجرا کنید.",
    "help.trouble.notConnected.summary": "«برنامهٔ کمکی محلی متصل نیست»",
    "help.trouble.notConnected.body":
      "نسخهٔ فعلی برنامهٔ کمکی را بارگیری کنید و مرحلهٔ ۳ همین صفحه را اجرا کنید. فرمان آن شناسهٔ همین افزونه را در خود دارد؛ بنابراین نسخهٔ نصب‌شده از فروشگاه و نسخهٔ توسعه ممکن است به ثبت جداگانه نیاز داشته باشند.",
    "help.trouble.rewrites.summary": "CLI پیدا می‌شود، اما بازنویسی ناموفق است",
    "help.trouble.rewrites.body":
      "با فرمان مرحلهٔ ۲ دوباره وارد حساب شوید و محدودیت‌های حساب ارائه‌دهنده را بررسی کنید. «دست» از همان حساب استفاده می‌کند و اشتراک هوش مصنوعی جداگانه‌ای ندارد. اگر در تنظیمات هوش مصنوعی مدل اختیاری تعیین شده است، آن را پاک کنید تا بازنویسی‌ها با مدل پیش‌فرض CLI انجام شوند.",
    "help.trouble.platform.summary": "از Windows یا Linux استفاده می‌کنم",
    "help.trouble.platform.body":
      "نصب‌کنندهٔ برنامهٔ کمکی اختیاری هوش مصنوعی فعلاً فقط از macOS پشتیبانی می‌کند. بررسی فارسی روی همهٔ سیستم‌های رومیزی مستقیماً در افزونه کار می‌کند و قابلیت‌های هوش مصنوعی با کلید API خودتان همه‌جا در دسترس است.",

    "help.aside.heading": "نوشته‌های شما روی دستگاهتان می‌ماند.",
    "help.aside.local":
      "بررسی املا و دستور زبان در مرورگر شما انجام می‌شود و متن شما برای بررسی به هیچ سروری فرستاده نمی‌شود.",
    "help.aside.ai":
      "کارهای هوش مصنوعی که درخواست می‌کنید، بخش انتخاب‌شده را (یا اگر چیزی انتخاب نشده باشد، کل کادر فعال را) برای ارائه‌دهندهٔ انتخابی شما می‌فرستند. بررسی معمولی دستور زبان روی دستگاه شما می‌ماند.",
    "help.aside.privacy": "سیاست حریم خصوصی",
    "help.aside.licenses": "موتورهای دستور زبان و اطلاعیه‌های متن‌باز",

    "help.status.checking": "در حال بررسی برنامهٔ کمکی محلی…",
    "help.status.timeout":
      "زمان بررسی به پایان رسید. مرحلهٔ ۳ را دوباره اجرا کنید و دوباره امتحان کنید.",
    "help.status.notConnected":
      "برنامهٔ کمکی متصل نیست. مرحلهٔ ۳ را کامل کنید و دوباره امتحان کنید.",
    "help.status.invalid":
      "برنامهٔ کمکی هوش مصنوعی وضعیت نامعتبری برگرداند. دوباره بررسی کنید یا راهنمای راه‌اندازی را باز کنید.",
    "help.status.connected": "برنامهٔ کمکی متصل است.",
    "help.status.found": "{name}: پیدا شد",
    "help.status.notFound": "{name}: پیدا نشد",
    "help.status.signInNote":
      "ورود به حساب و دسترسی حساب با نخستین بازنویسی بررسی می‌شود.",
    "help.status.failed": "بررسی اتصال ناموفق بود. دوباره امتحان کنید.",
    "help.status.saveFailed":
      "ذخیرهٔ ارائه‌دهنده ممکن نشد. آن را در تنظیمات هوش مصنوعی انتخاب کنید.",
  },
);
