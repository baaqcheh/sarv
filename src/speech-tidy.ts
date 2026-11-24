/** «می شه» → «می‌شه»: the model writes the prefix apart. */
export function tidyTranscript(text: string) {
  return text
    .replace(/(^|[\s«])(ن?می) (?=[\u0600-\u06FF])/g, "$1$2\u200c")
    .replace(/\s+([.،؛:!؟?])/g, "$1")
    .trim();
}
