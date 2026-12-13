// Hand-authored interface and scope text. Holiday names come only from the
// existing data projection. A missing local name stays an explicitly marked
// English fallback; no AI, dictionary or rule-generation service is involved.
const copy = {
  fr: {
    locale: 'fr_FR', title: year => `Jours fériés en France en ${year}`,
    description: (year, count) => `Calendrier des jours fériés nationaux en France en ${year} : ${count} dates, jours de la semaine et calendriers mensuels.`,
    heading: 'Jours fériés nationaux', navigation: 'Navigation du calendrier', home: 'Calendrier mondial des jours fériés',
    otherYear: year => `Jours fériés ${year}`, app: 'Ouvrir le calendrier interactif', language: 'Langues de cette page',
    months: 'Calendriers mensuels en anglais', monthNav: 'Mois de cette année (en anglais)',
    warning: 'Jours fériés légaux généraux : les règles locales, ultramarines ou sectorielles peuvent différer. Ces dates ne garantissent pas un jour de congé.',
    official: 'Calendrier vérifié dans le périmètre officiel indiqué.', statuses: { 'official-confirmed': 'confirmé par une source officielle', 'official-rule-derived': 'déduit de règles officielles', 'official-announced': 'annoncé officiellement' }, note: 'Notes de périmètre originales (en anglais)', rule: 'Dates calculées selon les règles du calendrier, sans garantie officielle.',
    sources: 'Sources officielles', nameFallback: 'Lorsqu’un nom local manque, le nom anglais est affiché.',
    attribution: 'Données issues de', credit: 'attribution', subscribe: 'S’abonner au calendrier national',
    footer: 'Calendrier mondial des jours fériés', rowType: 'Jour férié', directory: 'Tous les calendriers (en anglais)'
  },
  ja: {
    locale: 'ja_JP', title: year => `${year}年 日本の祝日カレンダー`,
    description: (year, count) => `${year}年の日本の祝日・休日${count}日分の日付と曜日、月別カレンダーを確認できます。`,
    heading: '国民の祝日・休日', navigation: 'カレンダーのナビゲーション', home: '世界の祝日カレンダー',
    otherYear: year => `${year}年の祝日`, app: '操作できるカレンダーを開く', language: 'このページの言語',
    months: '月別カレンダー（英語）', monthNav: 'この年の各月（英語）',
    warning: '国民の祝日と祝日法による休日を対象としています。伝統行事や個別の休暇制度とは異なります。',
    official: '記載の対象範囲について公的資料に基づく確認済みのカレンダーです。', statuses: { 'official-confirmed': '公的資料で確認済み', 'official-rule-derived': '公的な規則に基づく算出', 'official-announced': '公的発表済み' }, note: '対象範囲の原文（英語）', rule: '暦の規則から算出した日付であり、公的な確定情報を保証するものではありません。',
    sources: '公的資料', nameFallback: '現地語の名称がない場合は英語名を表示します。',
    attribution: 'データ提供元：', credit: '出典', subscribe: '国別カレンダーを購読する',
    footer: '世界の祝日カレンダー', rowType: '祝日・休日', directory: 'すべてのカレンダー（英語）'
  },
  'zh-CN': {
    locale: 'zh_CN', title: year => `${year}年中国法定节假日一览`,
    description: (year, count) => `查看${year}年中国全国性法定节假日的${count}条日历记录、日期、星期及逐月日历。`,
    heading: '全国性法定节假日', navigation: '日历导航', home: '全球节日日历',
    otherYear: year => `${year}年节假日`, app: '打开交互式日历', language: '本页语言',
    months: '逐月日历（英文）', monthNav: '本年度各月（英文）',
    warning: '本页列出全国性法定节日日期，不是完整放假调休安排，也不包含调整后的工作日或部分人群专属假期。',
    official: '已按所列官方证据的适用范围核对。', statuses: { 'official-confirmed': '官方资料确认', 'official-rule-derived': '依据官方规则推导', 'official-announced': '官方公布' }, note: '适用范围原文（英文）', rule: '依据历法规则计算的日期，不保证与官方安排一致。',
    sources: '官方资料', nameFallback: '缺少本地名称时显示英文名称。',
    attribution: '数据来源：', credit: '署名及来源', subscribe: '订阅全国默认日历',
    footer: '全球节日日历', rowType: '法定节假日', directory: '全部国家日历（英文）'
  }
};
export function annualTranslation(language) {
  if (!Object.hasOwn(copy, language)) throw new Error('Missing annual translation');
  return copy[language];
}
