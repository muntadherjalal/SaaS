export type Locale = 'ar' | 'en';
export type Direction = 'rtl' | 'ltr';

export const LOCALE_STORAGE_KEY = 'dawam_v4_locale';
export const DEFAULT_LOCALE: Locale = 'ar';
export const SUPPORTED_LOCALES: readonly Locale[] = ['ar', 'en'] as const;

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function localeDirection(locale: Locale): Direction {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

export function readStoredLocaleOverride(): Locale | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isLocale(raw)) {
        return raw;
      }
    }
  } catch {
    // Ignore storage read errors; fall back to company default or 'ar'.
  }
  return null;
}

export function writeStoredLocaleOverride(locale: Locale): boolean {
  if (!isLocale(locale)) return false;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      return true;
    }
  } catch {
    // Ignore storage write errors cleanly.
  }
  return false;
}

export function resolveEffectiveLocale(
  userOverride: Locale | null,
  companyPreferredLocale: Locale | null,
): Locale {
  if (userOverride && isLocale(userOverride)) return userOverride;
  if (companyPreferredLocale && isLocale(companyPreferredLocale)) return companyPreferredLocale;
  return DEFAULT_LOCALE;
}

export function applyDocumentLocale(locale: Locale): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.lang = locale;
  document.documentElement.dir = localeDirection(locale);
}

export interface Messages {
  // Brand & ribbon
  appWordmark: string;
  appSubtitleUnauth: string;
  demoRibbonBadge: string;
  demoRibbonNotice: string;
  footerNote: string;

  // Connectivity & session pills
  onlineStatus: string;
  offlineStatus: string;
  verifiedSessionPrefix: string;
  logoutAction: string;
  logoutBusy: string;

  // Theme & locale controls
  localeLabel: string;
  localeAr: string;
  localeEn: string;
  themeLabel: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;

  // Roles
  roleAdmin: string;
  roleAccountant: string;
  roleEmployee: string;
  roleKiosk: string;

  // Navigation
  navWorkspaceLabel: string;
  navEmployeeLabel: string;
  navOverview: string;
  navPeople: string;
  navOrganization: string;
  navAttendance: string;
  navCompany: string;
  navMyProfile: string;
  futureNotAvailableDesc: string;

  // Auth states
  checkingTitle: string;
  checkingBadge: string;
  checkingBody: string;
  offlineLockTitle: string;
  offlineLockDurableBadge: string;
  offlineLockMemoryBadge: string;
  offlineLockDurableBody: string;
  offlineLockMemoryBody: string;
  offlineLockCompleteBtn: string;
  offlineLockBusyBtn: string;
  dataLoadErrorPrefix: string;
  retryBtn: string;
  kioskScopeTitle: string;
  kioskScopeBadge: string;
  kioskScopeBody: string;
  defaultBranchFallback: string;

  // Login form
  loginTitle: string;
  loginIntro: string;
  loginBrandHeadline: string;
  loginBrandDescription: string;
  overviewSyncMetric: string;
  loginOfflinePrefix: string;
  loginOfflineBody: string;
  loginRetryCheckBtn: string;
  loginUsernameLabel: string;
  loginUsernamePlaceholder: string;
  loginPasswordLabel: string;
  loginSubmitBtn: string;
  loginSubmitBusy: string;
  loginValidationRequired: string;
  loginErrLockedPrefix: string;
  loginErrNetworkPrefix: string;
  loginErrSessionExpiredPrefix: string;
  loginErrInvalidPrefix: string;

  // HR shared
  hrOfflineBannerTitle: string;
  hrOfflineBannerBody: string;
  hrReconnectVerifyBtn: string;
  hrReconnectVerifying: string;
  hrScopeChangedNotice: string;
  hrReadOnlyBadge: string;
  hrAdminWriteBadge: string;
  hrLoading: string;
  hrEmpty: string;
  hrSearchPlaceholder: string;
  hrSearchBtn: string;
  hrClearFiltersBtn: string;
  hrRefreshBtn: string;
  hrSaveBtn: string;
  hrSavingBtn: string;
  hrCancelBtn: string;
  hrEditBtn: string;
  hrViewBtn: string;
  hrCloseBtn: string;
  hrReloadLatestBtn: string;
  hrVersionLabel: string;
  hrPageInfo: string;
  hrPrevPage: string;
  hrNextPage: string;
  hrTotalCount: string;
  hrVersionConflictTitle: string;
  hrVersionConflictBody: string;
  hrNameConflictBody: string;
  hrIdConflictTitle: string;
  hrIdConflictBody: string;
  hrForbiddenBody: string;
  hrNotFoundBody: string;
  hrValidationRequiredText: string;
  hrValidationControlChars: string;
  hrValidationMaxLength: string;
  hrSecureUuidUnavailable: string;
  hrUnknownOutcomeTitle: string;
  hrUnknownOutcomeBody: string;
  hrVerifyOutcomeBtn: string;
  hrStartFreshCreateBtn: string;
  hrOutcomeFoundTitle: string;
  hrOutcomeFoundBody: string;
  hrUpdateOutcomeFoundBody: string;
  hrWriteInProgressError: string;
  hrOutcomeNotFoundBody: string;
  hrOutcomeSessionEndedBody: string;

  // Overview
  overviewTitle: string;
  overviewSubtitle: string;
  overviewBranchesMetric: string;
  overviewDepartmentsMetric: string;
  overviewPeopleMetric: string;
  overviewCompanyMetric: string;
  overviewNotLoaded: string;
  overviewSyntheticNote: string;

  // People & Employee Profile
  peopleTitle: string;
  peopleSubtitle: string;
  peopleCreateGatedNotice: string;
  peopleFilterBranch: string;
  peopleFilterDepartment: string;
  peopleAllBranches: string;
  peopleAllDepartments: string;
  peopleColName: string;
  peopleColId: string;
  peopleColBranch: string;
  peopleColDepartment: string;
  peopleColJobTitle: string;
  peopleColActions: string;
  peopleUnassigned: string;
  peopleNoJobTitle: string;
  profileMyTitle: string;
  profileDetailTitle: string;
  profileEditTitle: string;
  profileDisplayNameLabel: string;
  profileBranchLabel: string;
  profileBranchImmutableHint: string;
  profileDepartmentLabel: string;
  profileJobTitleLabel: string;
  profileJobTitlePlaceholder: string;
  profileSavedNotice: string;
  profileNoPayEditHint: string;

  // Organization (Branches & Departments)
  orgTitle: string;
  orgSubtitle: string;
  orgBranchesTab: string;
  orgDepartmentsTab: string;
  orgBranchNameLabel: string;
  orgDepartmentNameLabel: string;
  orgCreateBranchTitle: string;
  orgCreateBranchBtn: string;
  orgRenameBranchTitle: string;
  orgCreateDepartmentTitle: string;
  orgCreateDepartmentBtn: string;
  orgRenameDepartmentTitle: string;
  orgNoDeleteHint: string;
  orgBranchCreatedNotice: string;
  orgBranchRenamedNotice: string;
  orgDepartmentCreatedNotice: string;
  orgDepartmentRenamedNotice: string;

  // Company Settings
  companyTitle: string;
  companySubtitle: string;
  companyDisplayNameLabel: string;
  companyPreferredLocaleLabel: string;
  companyAccentLabel: string;
  companyTimezoneLabel: string;
  companyMaxShiftHoursLabel: string;
  companyValidationTimezone: string;
  companyValidationMaxShift: string;
  companyAccentBlue: string;
  companyAccentTeal: string;
  companyAccentPurple: string;
  companyAccentAmber: string;
  companyPreferencesOnlyHint: string;
  companyLogoUnsupportedHint: string;
  companySavedNotice: string;
}

const AR_MESSAGES: Messages = {
  appWordmark: 'دوام',
  appSubtitleUnauth: 'واجهة PWA عربية أولاً (RTL) بمصادقة جلسة الخادم',
  demoRibbonBadge: 'نموذج أولي تجريبي (V4 Core HR)',
  demoRibbonNotice: 'بيانات اصطناعية فقط، بدون بيانات حقيقية أو نشر إنتاجي.',
  footerNote:
    'دوام — نموذج أولي تجريبي ببيانات اصطناعية فقط. التوقيتات بتوقيت الشركة (افتراضياً Asia/Baghdad) والمبالغ بالدينار العراقي (IQD).',

  onlineStatus: 'الشبكة متصلة',
  offlineStatus: 'غير متصل بالشبكة',
  verifiedSessionPrefix: 'جلسة موثقة',
  logoutAction: 'تسجيل الخروج',
  logoutBusy: 'جاري تسجيل الخروج...',

  localeLabel: 'اللغة',
  localeAr: 'العربية',
  localeEn: 'English',
  themeLabel: 'المظهر',
  themeSystem: 'النظام',
  themeLight: 'فاتح',
  themeDark: 'داكن',

  roleAdmin: 'مدير النظام (admin)',
  roleAccountant: 'المحاسب (accountant)',
  roleEmployee: 'موظف (employee)',
  roleKiosk: 'كشك الفرع (kiosk)',

  navWorkspaceLabel: 'تنقل مساحة العمل',
  navEmployeeLabel: 'تنقل الموظف',
  navOverview: 'نظرة عامة',
  navPeople: 'الموظفون',
  navOrganization: 'الفروع والأقسام',
  navAttendance: 'الحضور والرواتب',
  navCompany: 'إعدادات الشركة',
  navMyProfile: 'ملفي الوظيفي',
  futureNotAvailableDesc: 'هذه الوحدات مخططة ضمن خارطة الطريق اللاحقة وليست مفعلة في شريحة V4 الاصطناعية.',

  checkingTitle: 'التحقق من الجلسة',
  checkingBadge: 'جاري الفحص...',
  checkingBody: 'جاري التحقق من الجلسة الحالية عبر الخادم...',
  offlineLockTitle: 'تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة',
  offlineLockDurableBadge: 'إلغاء غير مؤكد (قفل محفوظ)',
  offlineLockMemoryBadge: 'قفل مؤقت في الذاكرة فقط',
  offlineLockDurableBody:
    'تم مسح البيانات الحساسة ورمز الحماية من الذاكرة المحلية، لكن تعذر تأكيد إلغاء الجلسة على الخادم بسبب عدم توفر الاتصال. يرجى استعادة الاتصال وإكمال تسجيل الخروج أو إعادة المصادقة قبل تنفيذ أي طلبات محمية.',
  offlineLockMemoryBody:
    'تم مسح البيانات الحساسة من الذاكرة المحلية، لكن تعذر حفظ علامة القفل في التخزين المحلي للمتصفح (لن يستمر القفل تلقائياً بعد إعادة التحميل). يرجى استعادة الاتصال وإكمال تسجيل الخروج.',
  offlineLockCompleteBtn: 'إكمال تسجيل الخروج / إعادة المصادقة',
  offlineLockBusyBtn: 'جاري التأكيد...',
  dataLoadErrorPrefix: 'تعذر تحميل البيانات من الخادم:',
  retryBtn: 'إعادة المحاولة',
  kioskScopeTitle: 'نطاق الكشك التجريبي',
  kioskScopeBadge: 'صلاحية مقيدة',
  kioskScopeBody:
    'حسب العقد المشترك، حساب الكشك مخصص لتسجيل حضور وانصراف موظفي الفرع فقط ولا يمكنه عرض سجلات الحضور أو معاينة الرواتب أو دليل الموارد البشرية.',
  defaultBranchFallback: 'الفرع التجريبي',

  loginTitle: 'تسجيل الدخول إلى دوام',
  loginBrandHeadline: 'إدارة القوى العاملة والحضور بدقة ووضوح تنفيذي',
  loginBrandDescription: 'مساحة عمل موحدة لمتابعة الموظفين والفروع والأقسام وسجل الحضور، مع معاينة تقديرية للرواتب بالدينار العراقي.',
  overviewSyncMetric: 'طابور المزامنة',
  loginIntro:
    'بيئة تجريبية محلية ببيانات اصطناعية فقط. يجب التحقق من الجلسة عبر الخادم قبل عرض أي بيانات محمية أو تسجيل الحضور.',
  loginOfflinePrefix: 'وضع عدم الاتصال:',
  loginOfflineBody: 'يتعذر تسجيل الدخول أو بدء جلسة جديدة بدون اتصال بالخادم (فشل مغلق).',
  loginRetryCheckBtn: 'إعادة فحص الجلسة',
  loginUsernameLabel: 'اسم المستخدم',
  loginUsernamePlaceholder: 'مثال: employee-1',
  loginPasswordLabel: 'كلمة المرور',
  loginSubmitBtn: 'تسجيل الدخول',
  loginSubmitBusy: 'جاري تسجيل الدخول...',
  loginValidationRequired: 'يرجى إدخال اسم المستخدم وكلمة المرور.',
  loginErrLockedPrefix: 'الحساب مقيد مؤقتاً:',
  loginErrNetworkPrefix: 'تعذر الاتصال بالخادم:',
  loginErrSessionExpiredPrefix: 'انتهت الجلسة:',
  loginErrInvalidPrefix: 'فشل تسجيل الدخول:',

  hrOfflineBannerTitle: 'بيانات الموارد البشرية مقفلة مؤقتاً',
  hrOfflineBannerBody:
    'تم مسح بيانات الموارد البشرية من الذاكرة عند فقدان الاتصال أو حدوث خطأ شبكة. لا تُحفظ بيانات الموارد البشرية محلياً ولا تُعاد محاولة التعديلات تلقائياً. يرجى استعادة الاتصال والتحقق من الجلسة قبل المتابعة.',
  hrReconnectVerifyBtn: 'التحقق من الجلسة وإعادة التفعيل',
  hrReconnectVerifying: 'جاري التحقق من الجلسة...',
  hrScopeChangedNotice:
    'تغير نطاق الجلسة على الخادم (409 SESSION_SCOPE_CHANGED). تم مسح بيانات الموارد البشرية وإعادة التحقق من الهوية؛ يرجى مراجعة الحالة قبل أي تعديل.',
  hrReadOnlyBadge: 'قراءة فقط',
  hrAdminWriteBadge: 'إدارة مفعلة',
  hrLoading: 'جاري تحميل السجلات من الخادم...',
  hrEmpty: 'لا توجد سجلات مطابقة ضمن النطاق الحالي.',
  hrSearchPlaceholder: 'بحث بالاسم أو المعرف...',
  hrSearchBtn: 'بحث',
  hrClearFiltersBtn: 'مسح التصفية',
  hrRefreshBtn: 'تحديث',
  hrSaveBtn: 'حفظ التغييرات',
  hrSavingBtn: 'جاري الحفظ...',
  hrCancelBtn: 'إلغاء',
  hrEditBtn: 'تعديل',
  hrViewBtn: 'عرض التفاصيل',
  hrCloseBtn: 'إغلاق',
  hrReloadLatestBtn: 'إعادة تحميل أحدث نسخة',
  hrVersionLabel: 'الإصدار',
  hrPageInfo: 'الصفحة',
  hrPrevPage: 'السابق',
  hrNextPage: 'التالي',
  hrTotalCount: 'الإجمالي',
  hrVersionConflictTitle: 'تعارض في إصدار السجل (409 VERSION_CONFLICT)',
  hrVersionConflictBody:
    'تم تعديل هذا السجل بواسطة طلب آخر منذ تحميله. لن يتم الكتابة فوقه تلقائياً — يرجى إعادة تحميل أحدث نسخة ومراجعة القيم قبل الحفظ مجدداً.',
  hrNameConflictBody: 'يوجد سجل آخر بنفس الاسم المطابق داخل الشركة (409 NAME_CONFLICT). يرجى اختيار اسم مختلف.',
  hrIdConflictTitle: 'تعارض في المعرف (409 ID_CONFLICT)',
  hrIdConflictBody:
    'المعرف المرسل مستخدم مسبقاً على الخادم. يرجى فحص الدليل ومطابقة السجل يدوياً قبل بدء إنشاء جديد.',
  hrForbiddenBody: 'ليست لديك صلاحية تنفيذ هذا الإجراء ضمن دور الجلسة الحالي (403).',
  hrNotFoundBody: 'السجل المطلوب غير موجود ضمن نطاق الشركة الحالية (404).',
  hrValidationRequiredText: 'هذا الحقل مطلوب ويجب أن يحتوي على نص غير فارغ.',
  hrValidationControlChars: 'يُمنع إدخال محارف التحكم أو محارف توجيه النص المخفية.',
  hrValidationMaxLength: 'يجب ألا يتجاوز النص 120 حرفاً (نقطة Unicode).',
  hrSecureUuidUnavailable:
    'يتعذر توليد معرف UUID آمن في هذا السياق (crypto.randomUUID غير متاح). لن يتم استخدام بديل ضعيف.',
  hrUnknownOutcomeTitle: 'نتيجة عملية الإنشاء غير مؤكدة',
  hrUnknownOutcomeBody:
    'فُقد الاتصال أثناء إرسال طلب الإنشاء. لم تتم إعادة الإرسال تلقائياً، وتم الاحتفاظ بالمعرف في ذاكرة الجلسة فقط للتحقق من الخادم بعد عودة الاتصال.',
  hrVerifyOutcomeBtn: 'التحقق من النتيجة على الخادم',
  hrStartFreshCreateBtn: 'إلغاء المعرف والبدء بإنشاء جديد',
  hrOutcomeFoundTitle: 'تم العثور على سجل بهذا المعرف على الخادم',
  hrOutcomeFoundBody:
    'يرجى مراجعة بيانات السجل المعروض من الخادم والتأكد مما إذا كان يطابق طلبك قبل بدء عملية إنشاء أخرى.',
  hrUpdateOutcomeFoundBody:
    'تم جلب أحدث نسخة من السجل القابل للتعديل من الخادم للمراجعة فقط — وجود السجل لا يثبت أن التعديل السابق قد نُفّذ أو لم يُستبدل بتغيير آخر. يرجى مقارنة القيم والإصدار الحالي قبل إعادة التعديل.',
  hrWriteInProgressError:
    'يوجد طلب تعديل موارد بشرية قيد التنفيذ أو غير محسوم النتيجة. يجب إكماله أو التحقق منه وإغلاقه صراحةً قبل إرسال طلب جديد.',
  hrOutcomeNotFoundBody:
    'لم يُعثر على سجل بهذا المعرف على الخادم (404). يمكنك إعادة الإرسال صراحةً بنفس المعرف أو بدء إنشاء جديد.',
  hrOutcomeSessionEndedBody:
    'انتهت الجلسة أو تغير المستخدم قبل التحقق من النتيجة. يرجى تسجيل الدخول والبحث في الدليل قبل إنشاء سجل جديد.',

  overviewTitle: 'مساحة عمل الموارد البشرية',
  overviewSubtitle: 'ملخص مستمد مباشرة من سجلات الشركة المصرح بها بدون مؤشرات وهمية.',
  overviewBranchesMetric: 'الفروع',
  overviewDepartmentsMetric: 'الأقسام',
  overviewPeopleMetric: 'الموظفون',
  overviewCompanyMetric: 'الشركة الحالية',
  overviewNotLoaded: 'غير محمّل',
  overviewSyntheticNote: 'ملاحظة: معاينة الرواتب الشهرية اسمية واصطناعية فقط دون دلالة تاريخ تعيين أو احتساب استحقاق فعلي.',

  peopleTitle: 'دليل الموظفين',
  peopleSubtitle: 'استعراض وتصفية ملفات الموظفين الحالية ضمن الشركة المصرح بها.',
  peopleCreateGatedNotice:
    'إنشاء موظف جديد موقوف حالياً ببوابة داخلية بانتظار اعتماد المالك؛ يمكن عرض وتعديل ملفات الموظفين الحاليين فقط.',
  peopleFilterBranch: 'الفرع',
  peopleFilterDepartment: 'القسم',
  peopleAllBranches: 'كل الفروع',
  peopleAllDepartments: 'كل الأقسام',
  peopleColName: 'الاسم',
  peopleColId: 'المعرف',
  peopleColBranch: 'الفرع',
  peopleColDepartment: 'القسم',
  peopleColJobTitle: 'المسمى الوظيفي',
  peopleColActions: 'إجراء',
  peopleUnassigned: 'غير معين',
  peopleNoJobTitle: '—',
  profileMyTitle: 'ملفي الوظيفي',
  profileDetailTitle: 'تفاصيل ملف الموظف',
  profileEditTitle: 'تعديل بيانات ملف الموظف',
  profileDisplayNameLabel: 'الاسم الظاهر',
  profileBranchLabel: 'الفرع (ثابت في V4)',
  profileBranchImmutableHint: 'نقل الموظف بين الفروع غير متاح في هذه المرحلة.',
  profileDepartmentLabel: 'القسم',
  profileJobTitleLabel: 'المسمى الوظيفي (اختياري)',
  profileJobTitlePlaceholder: 'مثال: منسق عمليات',
  profileSavedNotice: 'تم تحديث ملف الموظف بنجاح.',
  profileNoPayEditHint: 'تعديل الأجر أو السياسة المالية وإنشاء حسابات الدخول غير متاحين في شريحة V4.',

  orgTitle: 'الهيكل التنظيمي — الفروع والأقسام',
  orgSubtitle: 'إدارة الفروع والأقسام على مستوى الشركة (إنشاء وإعادة تسمية فقط؛ دون حذف أو نقل).',
  orgBranchesTab: 'الفروع',
  orgDepartmentsTab: 'الأقسام',
  orgBranchNameLabel: 'اسم الفرع',
  orgDepartmentNameLabel: 'اسم القسم',
  orgCreateBranchTitle: 'إنشاء فرع جديد',
  orgCreateBranchBtn: 'إنشاء فرع',
  orgRenameBranchTitle: 'إعادة تسمية الفرع',
  orgCreateDepartmentTitle: 'إنشاء قسم جديد',
  orgCreateDepartmentBtn: 'إنشاء قسم',
  orgRenameDepartmentTitle: 'إعادة تسمية القسم',
  orgNoDeleteHint: 'لا يدعم هذا الإصدار الحذف أو نقل الموظفين بين الفروع.',
  orgBranchCreatedNotice: 'تم إنشاء الفرع بنجاح.',
  orgBranchRenamedNotice: 'تم تحديث اسم الفرع بنجاح.',
  orgDepartmentCreatedNotice: 'تم إنشاء القسم بنجاح.',
  orgDepartmentRenamedNotice: 'تم تحديث اسم القسم بنجاح.',

  companyTitle: 'إعدادات عرض الشركة',
  companySubtitle: 'إعدادات الشركة الحالية (الاسم الظاهر، اللغة الافتراضية، اللون المميز، المنطقة الزمنية، والحد الأقصى للوردية).',
  companyDisplayNameLabel: 'الاسم الظاهر للشركة',
  companyPreferredLocaleLabel: 'اللغة الافتراضية للشركة',
  companyAccentLabel: 'اللون المميز المعتمد',
  companyTimezoneLabel: 'المنطقة الزمنية للشركة',
  companyMaxShiftHoursLabel: 'الحد الأقصى للوردية (ساعات)',
  companyValidationTimezone: 'يرجى إدخال منطقة زمنية IANA صالحة (مثل Asia/Baghdad).',
  companyValidationMaxShift: 'يجب أن يكون الحد الأقصى للوردية عدداً صحيحاً بين 1 و 24 ساعة.',
  companyAccentBlue: 'أزرق (Blue)',
  companyAccentTeal: 'فيروزي (Teal)',
  companyAccentPurple: 'بنفسجي (Purple)',
  companyAccentAmber: 'كهرماني (Amber)',
  companyPreferencesOnlyHint:
    'تُستخدم المنطقة الزمنية (افتراضياً Asia/Baghdad) والحد الأقصى للوردية (افتراضياً 16 ساعة) في قواعد الحضور ومعاينة الرواتب. اختيار اللغة الشخصي للمستخدم له الأولوية.',
  companyLogoUnsupportedHint: 'رفع شعار الشركة غير مدعوم في V4؛ يُعرض الشعار النصي الافتراضي حالياً.',
  companySavedNotice: 'تم حفظ إعدادات عرض الشركة بنجاح.',
};

const EN_MESSAGES: Messages = {
  appWordmark: 'Dawam',
  appSubtitleUnauth: 'Arabic-first PWA with server-verified session auth',
  demoRibbonBadge: 'Synthetic Prototype (V4 Core HR)',
  demoRibbonNotice: 'Synthetic data only — no real employee data or production deployment.',
  footerNote:
    'Dawam — synthetic prototype only. Timestamps use company timezone (default Asia/Baghdad) and amounts are in Iraqi Dinar (IQD).',

  onlineStatus: 'Online',
  offlineStatus: 'Offline',
  verifiedSessionPrefix: 'Verified session',
  logoutAction: 'Sign out',
  logoutBusy: 'Signing out...',

  localeLabel: 'Language',
  localeAr: 'العربية',
  localeEn: 'English',
  themeLabel: 'Theme',
  themeSystem: 'System',
  themeLight: 'Light',
  themeDark: 'Dark',

  roleAdmin: 'Administrator (admin)',
  roleAccountant: 'Accountant (accountant)',
  roleEmployee: 'Employee (employee)',
  roleKiosk: 'Branch Kiosk (kiosk)',

  navWorkspaceLabel: 'Workspace navigation',
  navEmployeeLabel: 'Employee navigation',
  navOverview: 'Overview',
  navPeople: 'People',
  navOrganization: 'Branches & Departments',
  navAttendance: 'Attendance & Payroll',
  navCompany: 'Company Settings',
  navMyProfile: 'My Profile',
  futureNotAvailableDesc: 'These modules are on the future roadmap and are not enabled in the V4 synthetic slice.',

  checkingTitle: 'Verifying Session',
  checkingBadge: 'Checking...',
  checkingBody: 'Verifying current session with the server...',
  offlineLockTitle: 'Interface Locked Locally — Server Sign-out Unconfirmed',
  offlineLockDurableBadge: 'Unconfirmed sign-out (saved lock)',
  offlineLockMemoryBadge: 'Memory-only temporary lock',
  offlineLockDurableBody:
    'Sensitive data and CSRF tokens were cleared from memory, but server revocation could not be confirmed offline. Reconnect and complete sign-out or re-authenticate before protected requests.',
  offlineLockMemoryBody:
    'Sensitive data was cleared from memory, but the local lock marker could not be saved in browser storage (the lock will not persist across reload). Reconnect and complete sign-out.',
  offlineLockCompleteBtn: 'Complete Sign-out / Re-authenticate',
  offlineLockBusyBtn: 'Confirming...',
  dataLoadErrorPrefix: 'Failed to load data from server:',
  retryBtn: 'Retry',
  kioskScopeTitle: 'Synthetic Kiosk Scope',
  kioskScopeBadge: 'Restricted role',
  kioskScopeBody:
    'Per the shared contract, the kiosk account is limited to branch attendance capture and cannot view attendance logs, payroll previews, or HR directory records.',
  defaultBranchFallback: 'Demo Branch',

  loginTitle: 'Sign in to Dawam',
  loginBrandHeadline: 'Workforce and attendance management with clarity',
  loginBrandDescription: 'One workspace for employees, branches, departments and attendance, with estimated payroll previews in Iraqi dinars.',
  overviewSyncMetric: 'Sync queue',
  loginIntro:
    'Local synthetic environment only. Server session verification is required before displaying protected data or recording attendance.',
  loginOfflinePrefix: 'Offline mode:',
  loginOfflineBody: 'Cannot sign in or start a new session while offline (fail closed).',
  loginRetryCheckBtn: 'Recheck session',
  loginUsernameLabel: 'Username',
  loginUsernamePlaceholder: 'e.g. employee-1',
  loginPasswordLabel: 'Password',
  loginSubmitBtn: 'Sign in',
  loginSubmitBusy: 'Signing in...',
  loginValidationRequired: 'Please enter both username and password.',
  loginErrLockedPrefix: 'Temporarily rate-limited:',
  loginErrNetworkPrefix: 'Server unreachable:',
  loginErrSessionExpiredPrefix: 'Session expired:',
  loginErrInvalidPrefix: 'Sign-in failed:',

  hrOfflineBannerTitle: 'HR Data Temporarily Locked',
  hrOfflineBannerBody:
    'Protected HR records were cleared from memory after network loss. HR data is never persisted offline and writes are never auto-retried. Reconnect and verify your session to resume.',
  hrReconnectVerifyBtn: 'Verify Session & Resume',
  hrReconnectVerifying: 'Verifying session...',
  hrScopeChangedNotice:
    'Server session scope changed (409 SESSION_SCOPE_CHANGED). Protected HR state was cleared and identity reverified; review before performing any action.',
  hrReadOnlyBadge: 'Read only',
  hrAdminWriteBadge: 'Admin access',
  hrLoading: 'Loading records from server...',
  hrEmpty: 'No matching records found in the current scope.',
  hrSearchPlaceholder: 'Search by name or ID...',
  hrSearchBtn: 'Search',
  hrClearFiltersBtn: 'Clear filters',
  hrRefreshBtn: 'Refresh',
  hrSaveBtn: 'Save changes',
  hrSavingBtn: 'Saving...',
  hrCancelBtn: 'Cancel',
  hrEditBtn: 'Edit',
  hrViewBtn: 'Inspect',
  hrCloseBtn: 'Close',
  hrReloadLatestBtn: 'Reload latest record',
  hrVersionLabel: 'Version',
  hrPageInfo: 'Page',
  hrPrevPage: 'Previous',
  hrNextPage: 'Next',
  hrTotalCount: 'Total',
  hrVersionConflictTitle: 'Record Version Conflict (409 VERSION_CONFLICT)',
  hrVersionConflictBody:
    'This record was updated elsewhere since you loaded it. Changes will not silently overwrite — reload the latest record and review before saving again.',
  hrNameConflictBody: 'Another record with the same normalized name already exists in this company (409 NAME_CONFLICT).',
  hrIdConflictTitle: 'Identifier Conflict (409 ID_CONFLICT)',
  hrIdConflictBody:
    'This submitted ID already exists on the server. Inspect the directory and reconcile manually before starting a new create.',
  hrForbiddenBody: 'You do not have permission for this action under your current session role (403).',
  hrNotFoundBody: 'The requested record was not found in the current company scope (404).',
  hrValidationRequiredText: 'This field is required and cannot be blank.',
  hrValidationControlChars: 'Control characters and embedded bidirectional override characters are not allowed.',
  hrValidationMaxLength: 'Text must be at most 120 Unicode characters.',
  hrSecureUuidUnavailable:
    'Secure UUID generation is unavailable in this context (crypto.randomUUID missing). No weak fallback is permitted.',
  hrUnknownOutcomeTitle: 'Create Outcome Unknown',
  hrUnknownOutcomeBody:
    'Connection was lost while creating the record. The request was not auto-retried; the submitted ID is held in session memory only so you can verify the server state after reconnecting.',
  hrVerifyOutcomeBtn: 'Verify Outcome on Server',
  hrStartFreshCreateBtn: 'Discard ID & Start New Create',
  hrOutcomeFoundTitle: 'Record Found on Server for Submitted ID',
  hrOutcomeFoundBody:
    'Review the current server record below to decide whether it matches your submission before starting another create.',
  hrUpdateOutcomeFoundBody:
    'Current server record fetched for review only — finding a mutable record does not prove whether your previous update committed or another edit occurred. Compare the current values and version before deciding to edit again.',
  hrWriteInProgressError:
    'Another HR write is currently in progress or has an unresolved outcome. Verify and explicitly dismiss it before starting another write.',
  hrOutcomeNotFoundBody:
    'No record with that ID was found on the server (404). You may explicitly submit again with the same ID or start fresh.',
  hrOutcomeSessionEndedBody:
    'Your session ended or changed before the outcome could be verified. Sign in and search the directory before creating again.',

  overviewTitle: 'Core HR Workspace',
  overviewSubtitle: 'Live summary from authorized company records — no fabricated KPIs.',
  overviewBranchesMetric: 'Branches',
  overviewDepartmentsMetric: 'Departments',
  overviewPeopleMetric: 'Employees',
  overviewCompanyMetric: 'Current Company',
  overviewNotLoaded: 'Not loaded',
  overviewSyntheticNote:
    'Note: Monthly payroll previews are nominal and synthetic only — no hire-date semantics or earned entitlement claims.',

  peopleTitle: 'People Directory',
  peopleSubtitle: 'Browse, search, filter, and inspect existing employee profiles within your company.',
  peopleCreateGatedNotice:
    'New employee creation is currently gated pending owner approval; viewing and editing existing employee profiles are enabled.',
  peopleFilterBranch: 'Branch',
  peopleFilterDepartment: 'Department',
  peopleAllBranches: 'All branches',
  peopleAllDepartments: 'All departments',
  peopleColName: 'Display Name',
  peopleColId: 'ID',
  peopleColBranch: 'Branch',
  peopleColDepartment: 'Department',
  peopleColJobTitle: 'Job Title',
  peopleColActions: 'Action',
  peopleUnassigned: 'Unassigned',
  peopleNoJobTitle: '—',
  profileMyTitle: 'My Employee Profile',
  profileDetailTitle: 'Employee Profile Detail',
  profileEditTitle: 'Edit Employee Profile',
  profileDisplayNameLabel: 'Display Name',
  profileBranchLabel: 'Branch (Immutable in V4)',
  profileBranchImmutableHint: 'Employee branch transfers are not supported in V4.',
  profileDepartmentLabel: 'Department',
  profileJobTitleLabel: 'Job Title (optional)',
  profileJobTitlePlaceholder: 'e.g. Operations Coordinator',
  profileSavedNotice: 'Employee profile updated.',
  profileNoPayEditHint: 'Pay policy/rate edits and sign-in account creation are not available in V4.',

  orgTitle: 'Organization — Branches & Departments',
  orgSubtitle: 'Manage company-scoped branches and departments (create and rename only; no delete or transfer).',
  orgBranchesTab: 'Branches',
  orgDepartmentsTab: 'Departments',
  orgBranchNameLabel: 'Branch Name',
  orgDepartmentNameLabel: 'Department Name',
  orgCreateBranchTitle: 'Create Branch',
  orgCreateBranchBtn: 'Create branch',
  orgRenameBranchTitle: 'Rename Branch',
  orgCreateDepartmentTitle: 'Create Department',
  orgCreateDepartmentBtn: 'Create department',
  orgRenameDepartmentTitle: 'Rename Department',
  orgNoDeleteHint: 'Deletions and branch transfers are not supported in this slice.',
  orgBranchCreatedNotice: 'Branch created.',
  orgBranchRenamedNotice: 'Branch renamed.',
  orgDepartmentCreatedNotice: 'Department created.',
  orgDepartmentRenamedNotice: 'Department renamed.',

  companyTitle: 'Company Display Settings',
  companySubtitle: 'Company settings (name, default locale, accent, timezone, and max shift hours).',
  companyDisplayNameLabel: 'Company Display Name',
  companyPreferredLocaleLabel: 'Default Company Language',
  companyAccentLabel: 'Approved Accent Preset',
  companyTimezoneLabel: 'Company Timezone',
  companyMaxShiftHoursLabel: 'Max Shift Hours',
  companyValidationTimezone: 'Please enter a valid IANA timezone (e.g. Asia/Baghdad).',
  companyValidationMaxShift: 'Max shift hours must be an integer between 1 and 24.',
  companyAccentBlue: 'Blue',
  companyAccentTeal: 'Teal',
  companyAccentPurple: 'Purple',
  companyAccentAmber: 'Amber',
  companyPreferencesOnlyHint:
    'Company timezone (default Asia/Baghdad) and max shift hours (default 16h) govern attendance review and payroll preview. Personal language override takes precedence.',
  companyLogoUnsupportedHint: 'Company logo upload is not supported in V4; working wordmark/initials are shown.',
  companySavedNotice: 'Company display settings saved.',
};

export const MESSAGES: Record<Locale, Messages> = {
  ar: AR_MESSAGES,
  en: EN_MESSAGES,
};

export function getMessages(locale: Locale): Messages {
  return MESSAGES[locale] ?? AR_MESSAGES;
}
