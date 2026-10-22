import { defineMessages } from "./define";

export const assistant = defineMessages(
  {
    "category.correctness": "Correctness",
    "category.clarity": "Clarity",
    "category.engagement": "Engagement",
    "category.delivery": "Delivery",
    "category.all": "All",
    "assistant.undoLast": "Undo last correction",

    // In-page assistant panel
    "assistant.selectionToolbar": "Actions for selected text",
    "assistant.panel": "Vira writing assistant",
    "assistant.title": "Vira",
    "assistant.openSettings": "Open settings",
    "assistant.close": "Close assistant",
    "assistant.tools": "Writing tools",
    "assistant.tab.suggestions": "Suggestions",
    "assistant.tab.rewrite": "Rewrite",
    "assistant.tab.translate": "Translate",
    "assistant.filterChip": "{category} {count}",
    "assistant.checking": "Checking…",
    "assistant.checkUnavailable": "Check unavailable",
    "assistant.suggestions": "Suggestions",
    "assistant.position": "{current} / {total}",
    "assistant.previous": "Previous suggestion",
    "assistant.next": "Next suggestion",
    "assistant.limitNotice": "Checking the first {count} characters.",
    "assistant.emptyCategory": "No suggestions in this category",
    "assistant.empty": "No suggestions",
    "assistant.retry": "Retry",
    "assistant.checkContext": "Check context",
    "assistant.checkContextTitle": "Check context with AI",
    "assistant.allSuggestions": "All {count} suggestions",
    "assistant.hideList": "Hide list",
    "assistant.showAll": "Show all suggestions",
    "assistant.review": "Review",
    "assistant.shortcuts": "Keyboard shortcuts",
    "assistant.remove": "Remove",
    "assistant.checkSpelling": "Check spelling",
    "assistant.accept": "Accept",
    "assistant.acceptTitle": "Accept suggestion",
    "assistant.dismiss": "Dismiss",
    "assistant.dictionary": "＋ Dictionary",
    "assistant.dictionaryTitle": "Add to dictionary",
    "assistant.why": "Why?",
    "assistant.switchLight": "Switch to light mode",
    "assistant.switchDark": "Switch to dark mode",

    // Status announcements
    "assistant.status.addedToDictionary": "Added to dictionary",
    "assistant.status.draftRefreshed":
      "The draft changed. Suggestions refreshed.",
    "assistant.status.couldNotApply":
      "This editor could not apply the suggestion.",
    "assistant.status.accepted": "Suggestion accepted",
    "assistant.status.changedSinceCorrection":
      "The draft changed since this correction.",
    "assistant.status.undone": "Correction undone",
    "assistant.status.dismissed": "Suggestion dismissed",
    "assistant.status.regenerate": "The draft changed. Generate a new rewrite.",
    "assistant.status.translationApplied": "Translation applied",
    "assistant.status.rewriteApplied": "Rewrite applied",
    "assistant.status.rewriteNotApplied":
      "The rewrite could not be applied. Your editor may have changed.",

    // Rewrite and translation
    "rewrite.improve": "Improve writing",
    "rewrite.fix": "Fix grammar & spelling",
    "rewrite.rephrase": "Rephrase",
    "rewrite.concise": "Make concise",
    "rewrite.formal": "More professional",
    "rewrite.friendly": "More friendly",
    "rewrite.confident": "More confident",
    "rewrite.simple": "Simplify",
    "rewrite.selectText": "Select some text to start.",
    "rewrite.translating": "Translating…",
    "rewrite.rewriting": "Rewriting…",
    "rewrite.cancel": "Cancel",
    "rewrite.setupGuide": "Open setup guide",
    "rewrite.showOriginal": "Show original",
    "rewrite.translation": "Translation",
    "rewrite.suggested": "Suggested rewrite",
    "rewrite.useTranslation": "Use this translation",
    "rewrite.useRewrite": "Use this rewrite",
    "rewrite.discard": "Discard",
    "rewrite.anotherVersion": "Another version",
    "rewrite.style": "Style",
    "rewrite.styleLabel": "Rewrite style",
    "rewrite.generate": "Generate rewrite",
    "rewrite.translateReplace": "Translate & replace",
    "rewrite.generateAnother": "Generate another version",
    "rewrite.yourPrompts": "Your prompts",
    "rewrite.aiSettings": "AI settings",
    "rewrite.aiSetup": "AI setup",
    "rewrite.translateTo": "Translate to",
    "rewrite.translationLanguage": "Translation language",
    "rewrite.languageAuto": "Automatic · English ⇄ فارسی",
    "rewrite.languageEnglish": "English",
    "rewrite.translate": "Translate",

    // Saved prompts
    "prompt.name": "Prompt name",
    "prompt.namePlaceholder": "e.g. My LinkedIn voice",
    "prompt.instructions": "Rewrite instructions",
    "prompt.instructionsPlaceholder":
      "Use short sentences, keep my tone and avoid buzzwords.",
    "prompt.save": "Save prompt",
    "prompt.cancelEdit": "Cancel edit",
    "prompt.edit": "Edit",
    "prompt.editLabel": "Edit prompt {name}",
    "prompt.delete": "Delete",
    "prompt.deleteLabel": "Delete prompt {name}",
    "prompt.deleteFailed": "Could not delete this prompt. Try again.",
    "prompt.missingFields": "Enter a name and rewrite instructions.",
    "prompt.limit":
      "You can save up to {max} prompts. Edit or delete one first.",
    "prompt.saveFailed": "Could not save this prompt.",

    // Tone
    "stats.tone.neutral": "Neutral",
    "stats.tone.friendly": "Friendly",
    "stats.tone.concerned": "Concerned",
    "stats.tone.formal": "Formal",
    "stats.tone.informal": "Informal",
    "stats.tone.confident": "Confident",

    // Keyboard shortcuts
    "shortcut.translate": "Translate",
    "shortcut.rewrite": "Rewrite",
    "shortcut.assistant": "Open assistant",
    "shortcut.navigate": "Next / previous correction",
    "shortcut.accept": "Accept correction",
    "shortcut.dismiss": "Dismiss correction",
    "shortcut.undo": "Undo Vira edit",
    "shortcut.close": "Close",

    // Errors
    "error.checkUnavailable": "Local grammar check unavailable.",
    "error.checkUnavailableReload":
      "Local grammar check unavailable. Reload Vira and try again.",
    "error.localCheckStart":
      "Local checking could not start. Reload Vira and try again.",
    "error.draftTooLong": "Draft exceeds the live check limit.",
    "error.selectLength":
      "Select between {min} and {max} characters to rewrite.",
    "error.noRewrite": "The provider returned no rewrite. Try again.",
    "error.rewriteFailed": "The rewrite failed. Try again.",
    "error.promptMissing":
      "This saved prompt no longer exists. Choose another prompt.",
    "error.aiStartFailed": "Could not start the local AI request.",
    "error.draftChangedSelectField":
      "The draft changed. Select the text field to refresh suggestions.",
    "error.selectField": "Select a text field on this page first.",
    "error.helperMissing":
      "Vira’s local helper is not installed. Open the setup guide to connect your AI.",
    "error.helperNotConnected":
      "Vira’s local helper is not connected. Open the setup guide and run the helper installation command.",
    "error.aiTimeout":
      "The local AI request timed out. Try again or choose another provider in Settings.",
    "error.bridgeInvalid": "The local AI bridge returned an invalid response.",
    "error.bridgeDisconnected":
      "The local AI bridge disconnected. Check the connection in Settings.",
    "error.rewriteCancelled": "The rewrite was cancelled.",
    "error.bridgeUnreachable": "Could not contact the local AI bridge.",
    "provider.error.MISSING_KEY":
      "Add your {provider} API key in Vira's settings.",
    "provider.error.MISSING_MODEL":
      "Choose a {provider} model in Vira's settings.",
    "provider.error.MISSING_URL": "Enter the API address in Vira's settings.",
    "provider.error.INVALID_KEY":
      "{provider} did not accept the API key. Check it in Vira's settings.",
    "provider.error.RATE_LIMITED":
      "{provider} rate limit reached. Wait a moment, or check your plan's limits.",
    "provider.error.MODEL_NOT_FOUND":
      "{provider} could not find this model. Choose another in Vira's settings.",
    "provider.error.UNREACHABLE":
      "Could not reach {provider}. Check your connection and the API address.",
    "provider.error.UNREACHABLE_OLLAMA":
      "Could not reach Ollama. Make sure it is running, and allow extensions with OLLAMA_ORIGINS=chrome-extension://*.",
    "provider.error.ORIGIN_BLOCKED":
      "Ollama blocked the request from Vira. Start Ollama with OLLAMA_ORIGINS=chrome-extension://* and try again.",
    "provider.error.REFUSED": "{provider} declined this request.",
    "provider.error.EMPTY": "{provider} returned no text. Try again.",
    "provider.error.CANCELLED": "The rewrite was cancelled.",
    "provider.error.TIMEOUT": "{provider} took too long to answer. Try again.",
    "provider.error.FAILED": "The {provider} request failed.",
    "provider.error.detail": "{message} ({detail})",
  },
  {
    "category.correctness": "درستی",
    "category.clarity": "وضوح",
    "category.engagement": "گیرایی",
    "category.delivery": "لحن و بیان",
    "category.all": "همه",
    "assistant.undoLast": "واگرد آخرین اصلاح",

    "assistant.selectionToolbar": "گزینه‌های متن انتخاب‌شده",
    "assistant.panel": "دستیار نوشتن ویرا",
    "assistant.title": "ویرا",
    "assistant.openSettings": "باز کردن تنظیمات",
    "assistant.close": "بستن دستیار",
    "assistant.tools": "ابزارهای نوشتن",
    "assistant.tab.suggestions": "پیشنهادها",
    "assistant.tab.rewrite": "بازنویسی",
    "assistant.tab.translate": "ترجمه",
    "assistant.filterChip": "{category} {count}",
    "assistant.checking": "در حال بررسی…",
    "assistant.checkUnavailable": "بررسی در دسترس نیست",
    "assistant.suggestions": "پیشنهادها",
    "assistant.position": "{current} از {total}",
    "assistant.previous": "پیشنهاد قبلی",
    "assistant.next": "پیشنهاد بعدی",
    "assistant.limitNotice": "فقط {count} نویسهٔ نخست بررسی می‌شود.",
    "assistant.emptyCategory": "در این دسته پیشنهادی نیست",
    "assistant.empty": "پیشنهادی نیست",
    "assistant.retry": "تلاش دوباره",
    "assistant.checkContext": "بررسی بافت متن",
    "assistant.checkContextTitle": "بررسی بافت متن با هوش مصنوعی",
    "assistant.allSuggestions": "همهٔ {count} پیشنهاد",
    "assistant.hideList": "پنهان کردن فهرست",
    "assistant.showAll": "نمایش همهٔ پیشنهادها",
    "assistant.review": "بازبینی",
    "assistant.shortcuts": "میان‌برهای صفحه‌کلید",
    "assistant.remove": "حذف",
    "assistant.checkSpelling": "بررسی املا",
    "assistant.accept": "پذیرفتن",
    "assistant.acceptTitle": "پذیرفتن پیشنهاد",
    "assistant.dismiss": "نادیده گرفتن",
    "assistant.dictionary": "＋ واژه‌نامه",
    "assistant.dictionaryTitle": "افزودن به واژه‌نامه",
    "assistant.why": "چرا؟",
    "assistant.switchLight": "رفتن به حالت روشن",
    "assistant.switchDark": "رفتن به حالت تیره",

    "assistant.status.addedToDictionary": "به واژه‌نامه افزوده شد",
    "assistant.status.draftRefreshed": "متن تغییر کرد. پیشنهادها به‌روز شد.",
    "assistant.status.couldNotApply":
      "این ویرایشگر نتوانست پیشنهاد را اعمال کند.",
    "assistant.status.accepted": "پیشنهاد پذیرفته شد",
    "assistant.status.changedSinceCorrection":
      "متن پس از این اصلاح تغییر کرده است.",
    "assistant.status.undone": "اصلاح واگرد شد",
    "assistant.status.dismissed": "پیشنهاد نادیده گرفته شد",
    "assistant.status.regenerate": "متن تغییر کرد. بازنویسی تازه‌ای بسازید.",
    "assistant.status.translationApplied": "ترجمه جایگزین شد",
    "assistant.status.rewriteApplied": "بازنویسی جایگزین شد",
    "assistant.status.rewriteNotApplied":
      "بازنویسی اعمال نشد. شاید ویرایشگر تغییر کرده باشد.",

    "rewrite.improve": "بهتر کردن نوشته",
    "rewrite.fix": "اصلاح دستور زبان و املا",
    "rewrite.rephrase": "بیان دیگر",
    "rewrite.concise": "کوتاه‌تر کردن",
    "rewrite.formal": "حرفه‌ای‌تر",
    "rewrite.friendly": "دوستانه‌تر",
    "rewrite.confident": "با اطمینان بیشتر",
    "rewrite.simple": "ساده‌تر کردن",
    "rewrite.selectText": "برای شروع، بخشی از متن را انتخاب کنید.",
    "rewrite.translating": "در حال ترجمه…",
    "rewrite.rewriting": "در حال بازنویسی…",
    "rewrite.cancel": "لغو",
    "rewrite.setupGuide": "باز کردن راهنمای راه‌اندازی",
    "rewrite.showOriginal": "نمایش متن اصلی",
    "rewrite.translation": "ترجمه",
    "rewrite.suggested": "بازنویسی پیشنهادی",
    "rewrite.useTranslation": "استفاده از این ترجمه",
    "rewrite.useRewrite": "استفاده از این بازنویسی",
    "rewrite.discard": "کنار گذاشتن",
    "rewrite.anotherVersion": "نسخهٔ دیگر",
    "rewrite.style": "سبک",
    "rewrite.styleLabel": "سبک بازنویسی",
    "rewrite.generate": "ساختن بازنویسی",
    "rewrite.translateReplace": "ترجمه و جایگزینی",
    "rewrite.generateAnother": "ساختن نسخهٔ دیگر",
    "rewrite.yourPrompts": "پرامپت‌های شما",
    "rewrite.aiSettings": "تنظیمات هوش مصنوعی",
    "rewrite.aiSetup": "راه‌اندازی هوش مصنوعی",
    "rewrite.translateTo": "ترجمه به",
    "rewrite.translationLanguage": "زبان ترجمه",
    "rewrite.languageAuto": "خودکار · انگلیسی ⇄ فارسی",
    "rewrite.languageEnglish": "انگلیسی",
    "rewrite.translate": "ترجمه",

    "prompt.name": "نام پرامپت",
    "prompt.namePlaceholder": "مثلاً لحن من در لینکدین",
    "prompt.instructions": "دستورالعمل بازنویسی",
    "prompt.instructionsPlaceholder":
      "جمله‌ها را کوتاه کن، لحنم را حفظ کن و از واژه‌های کلیشه‌ای پرهیز کن.",
    "prompt.save": "ذخیرهٔ پرامپت",
    "prompt.cancelEdit": "لغو ویرایش",
    "prompt.edit": "ویرایش",
    "prompt.editLabel": "ویرایش پرامپت {name}",
    "prompt.delete": "حذف",
    "prompt.deleteLabel": "حذف پرامپت {name}",
    "prompt.deleteFailed": "حذف این پرامپت ممکن نشد. دوباره تلاش کنید.",
    "prompt.missingFields": "نام و دستورالعمل بازنویسی را وارد کنید.",
    "prompt.limit":
      "حداکثر {max} پرامپت می‌توانید ذخیره کنید. اول یکی را ویرایش یا حذف کنید.",
    "prompt.saveFailed": "ذخیرهٔ این پرامپت ممکن نشد.",

    "stats.tone.neutral": "خنثی",
    "stats.tone.friendly": "دوستانه",
    "stats.tone.concerned": "نگران",
    "stats.tone.formal": "رسمی",
    "stats.tone.informal": "خودمانی",
    "stats.tone.confident": "مطمئن",

    "shortcut.translate": "ترجمه",
    "shortcut.rewrite": "بازنویسی",
    "shortcut.assistant": "باز کردن دستیار",
    "shortcut.navigate": "اصلاح بعدی / قبلی",
    "shortcut.accept": "پذیرفتن اصلاح",
    "shortcut.dismiss": "نادیده گرفتن اصلاح",
    "shortcut.undo": "واگرد ویرایش ویرا",
    "shortcut.close": "بستن",

    "error.checkUnavailable": "بررسی محلی دستور زبان در دسترس نیست.",
    "error.checkUnavailableReload":
      "بررسی محلی دستور زبان در دسترس نیست. ویرا را از نو بارگذاری کنید و دوباره تلاش کنید.",
    "error.localCheckStart":
      "بررسی محلی آغاز نشد. ویرا را از نو بارگذاری کنید و دوباره تلاش کنید.",
    "error.draftTooLong": "متن از سقف بررسی زنده بلندتر است.",
    "error.selectLength":
      "برای بازنویسی، بین {min} تا {max} نویسه انتخاب کنید.",
    "error.noRewrite":
      "سرویس هوش مصنوعی بازنویسی‌ای برنگرداند. دوباره تلاش کنید.",
    "error.rewriteFailed": "بازنویسی ناموفق بود. دوباره تلاش کنید.",
    "error.promptMissing":
      "این پرامپت ذخیره‌شده دیگر وجود ندارد. پرامپت دیگری انتخاب کنید.",
    "error.aiStartFailed": "درخواست هوش مصنوعی محلی آغاز نشد.",
    "error.draftChangedSelectField":
      "متن تغییر کرد. برای به‌روز شدن پیشنهادها، کادر متن را انتخاب کنید.",
    "error.selectField": "اول یک کادر متن در این صفحه انتخاب کنید.",
    "error.helperMissing":
      "برنامهٔ کمکی محلی ویرا نصب نیست. برای اتصال هوش مصنوعی، راهنمای راه‌اندازی را باز کنید.",
    "error.helperNotConnected":
      "برنامهٔ کمکی محلی ویرا متصل نیست. راهنمای راه‌اندازی را باز کنید و فرمان نصب برنامهٔ کمکی را اجرا کنید.",
    "error.aiTimeout":
      "مهلت درخواست هوش مصنوعی محلی تمام شد. دوباره تلاش کنید یا در تنظیمات سرویس دیگری انتخاب کنید.",
    "error.bridgeInvalid": "پل هوش مصنوعی محلی پاسخ نامعتبری برگرداند.",
    "error.bridgeDisconnected":
      "اتصال پل هوش مصنوعی محلی قطع شد. اتصال را در تنظیمات بررسی کنید.",
    "error.rewriteCancelled": "بازنویسی لغو شد.",
    "error.bridgeUnreachable": "ارتباط با پل هوش مصنوعی محلی برقرار نشد.",
    "provider.error.MISSING_KEY":
      "کلید API {provider} را در تنظیمات ویرا وارد کنید.",
    "provider.error.MISSING_MODEL":
      "یک مدل {provider} را در تنظیمات ویرا انتخاب کنید.",
    "provider.error.MISSING_URL": "نشانی API را در تنظیمات ویرا وارد کنید.",
    "provider.error.INVALID_KEY":
      "{provider} کلید API را نپذیرفت. آن را در تنظیمات ویرا بررسی کنید.",
    "provider.error.RATE_LIMITED":
      "به سقف درخواست‌های {provider} رسیده‌اید. کمی صبر کنید یا محدودیت‌های طرح خود را بررسی کنید.",
    "provider.error.MODEL_NOT_FOUND":
      "{provider} این مدل را پیدا نکرد. مدل دیگری را در تنظیمات ویرا انتخاب کنید.",
    "provider.error.UNREACHABLE":
      "ارتباط با {provider} برقرار نشد. اتصال اینترنت و نشانی API را بررسی کنید.",
    "provider.error.UNREACHABLE_OLLAMA":
      "ارتباط با Ollama برقرار نشد. مطمئن شوید در حال اجراست و با OLLAMA_ORIGINS=chrome-extension://* به افزونه‌ها اجازه دهید.",
    "provider.error.ORIGIN_BLOCKED":
      "Ollama درخواست ویرا را مسدود کرد. Ollama را با OLLAMA_ORIGINS=chrome-extension://* اجرا کنید و دوباره تلاش کنید.",
    "provider.error.REFUSED": "{provider} این درخواست را رد کرد.",
    "provider.error.EMPTY": "{provider} متنی برنگرداند. دوباره تلاش کنید.",
    "provider.error.CANCELLED": "بازنویسی لغو شد.",
    "provider.error.TIMEOUT":
      "پاسخ {provider} بیش از حد طول کشید. دوباره تلاش کنید.",
    "provider.error.FAILED": "درخواست {provider} ناموفق بود.",
    "provider.error.detail": "{message} ({detail})",
  },
);
