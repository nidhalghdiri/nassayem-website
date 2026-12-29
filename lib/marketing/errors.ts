// Texts for the error codes of the marketing API. Safe in Client Components.

const ERRORS: Record<string, { en: string; ar: string }> = {
  FORBIDDEN: { en: "You are not allowed to do this.", ar: "لا تملك صلاحية القيام بذلك." },
  NOT_FOUND: { en: "This campaign no longer exists.", ar: "هذه الحملة لم تعد موجودة." },
  WRONG_STATUS: {
    en: "The campaign changed in the meantime. Refresh the page and try again.",
    ar: "تغيّرت الحملة في هذه الأثناء. حدّث الصفحة وحاول مرة أخرى.",
  },
  NOT_DRAFT: {
    en: "Only a draft can be changed. Move the campaign back to draft first.",
    ar: "يمكن تعديل المسودة فقط. أعد الحملة إلى مسودة أولاً.",
  },
  INVALID: { en: "Please check the highlighted information.", ar: "يرجى التحقق من البيانات المدخلة." },
  NO_TEMPLATE: { en: "Choose a template first.", ar: "اختر قالباً أولاً." },
  TEMPLATE_UNAVAILABLE: {
    en: "This template is not an approved marketing template.",
    ar: "هذا القالب ليس قالباً تسويقياً معتمداً.",
  },
  NO_IMAGE: { en: "Add the header image.", ar: "أضف صورة الترويسة." },
  IMAGE_TYPE: { en: "Use a JPG or PNG image.", ar: "استخدم صورة JPG أو PNG." },
  IMAGE_TOO_LARGE: { en: "The image must be under 4 MB.", ar: "يجب أن تكون الصورة أقل من 4 ميجابايت." },
  VARIABLES: { en: "Fill in every template variable.", ar: "أكمل جميع متغيرات القالب." },
  NO_RECIPIENTS: { en: "Import the customer list first.", ar: "استورد قائمة العملاء أولاً." },
  MISSING_VALUES: {
    en: "{count} customers have no value for a variable. Add a default text for it.",
    ar: "{count} من العملاء ليس لديهم قيمة لأحد المتغيرات. أضف نصاً افتراضياً له.",
  },
  NO_OWN_NUMBER: {
    en: "Your user has no WhatsApp number. Ask a manager to add it in Users.",
    ar: "لا يوجد رقم واتساب في حسابك. اطلب من المدير إضافته في صفحة المستخدمين.",
  },
  FILE_TYPE: { en: "Use an Excel (.xlsx) or CSV file.", ar: "استخدم ملف Excel ‏(.xlsx) أو CSV." },
  FILE_TOO_LARGE: { en: "The file must be under 4 MB.", ar: "يجب أن يكون الملف أقل من 4 ميجابايت." },
  FILE_EMPTY: { en: "The file has no customers.", ar: "الملف لا يحتوي على عملاء." },
  FILE_UNREADABLE: { en: "This Excel file could not be read.", ar: "تعذّرت قراءة ملف Excel." },
  TOO_MANY_ROWS: { en: "Import at most 20,000 customers at a time.", ar: "يمكن استيراد 20,000 عميل كحد أقصى في المرة." },
  PHONE_COLUMN: { en: "Choose the phone number column.", ar: "اختر عمود رقم الهاتف." },
  INVALID_PHONE: {
    en: "Enter the number with its country code, e.g. 96890000000.",
    ar: "أدخل الرقم مع رمز الدولة، مثل 96890000000.",
  },
  // Template form
  NAME: {
    en: "The template name can only use small English letters, numbers and _.",
    ar: "اسم القالب يقبل فقط الأحرف الإنجليزية الصغيرة والأرقام و _.",
  },
  HEADER_EMPTY: { en: "Write the header text.", ar: "اكتب نص الترويسة." },
  HEADER_VARIABLE: { en: "The header cannot contain variables.", ar: "لا يمكن أن تحتوي الترويسة على متغيرات." },
  FOOTER_VARIABLE: { en: "The footer cannot contain variables.", ar: "لا يمكن أن يحتوي التذييل على متغيرات." },
  VARIABLE_ORDER: {
    en: "Number the variables in order: {{1}}, {{2}}, {{3}}.",
    ar: "رقّم المتغيرات بالترتيب: {{1}} ثم {{2}} ثم {{3}}.",
  },
  VARIABLE_EDGE: {
    en: "The message cannot start or end with a variable.",
    ar: "لا يمكن أن تبدأ الرسالة أو تنتهي بمتغير.",
  },
  EXAMPLES: { en: "Give an example for every variable.", ar: "أضف مثالاً لكل متغير." },
  URL_VARIABLE: { en: "Button links cannot contain variables.", ar: "روابط الأزرار لا تقبل المتغيرات." },
  PHONE: {
    en: "Write the button's phone number like +96899551237.",
    ar: "اكتب رقم الزر بهذه الصيغة: ‎+96899551237.",
  },
  TOO_MANY_BUTTONS: {
    en: "Use at most 3 reply buttons, 2 links and 1 phone button.",
    ar: "الحد الأقصى 3 أزرار رد و رابطان وزر اتصال واحد.",
  },
  SERVER: { en: "Something went wrong. Please try again.", ar: "حدث خطأ. حاول مرة أخرى." },
};

export type ApiError = { code?: string; error?: string; count?: number };

export function errorText(e: ApiError, isEn: boolean): string {
  if (e.error) return e.error; // Meta's own explanation
  const known = ERRORS[e.code ?? ""] ?? ERRORS.SERVER;
  return (isEn ? known.en : known.ar).replace("{count}", String(e.count ?? ""));
}
