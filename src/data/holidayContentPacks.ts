// H6: localized templates for neutral calendar facts, and translations of the
// existing Worker cultural-information catalogue. Match the exact catalogue
// signature instead of guessing a festival from its display name.
import type { CulturalInfo } from '../types';

export type ContentPack = { solarContext: string; solarOrigin: string; solarNonstatutory: string; equinox: string; solstice: string; japanese: string; indian: string; celtic: string; nordic: string; statutory: string; bank: string; other: string; predicted: string; official: string; projected: string; excluded: string; original: string; source: string; regionalStatutory: string; regionalBank: string; regionalOther: string };
export const CONTENT_PACKS: Record<string, ContentPack> = {
  "en": {
    "solarContext": "One of the 24 solar terms in the traditional Chinese calendar.",
    "solarOrigin": "Ancient Chinese observations of the Sun’s annual apparent motion.",
    "solarNonstatutory": "This entry represents the solar term, not a statutory public holiday.",
    "equinox": "An equinox is the moment the Sun crosses the celestial equator; day and night are approximately equal.",
    "solstice": "A solstice marks an annual extreme of daylight length; the seasons are opposite in the two hemispheres.",
    "japanese": "A traditional Japanese observance associated with seasonal changes and the calendar.",
    "indian": "One of the traditional seasons (ritu) of the Indian calendar.",
    "celtic": "A traditional Celtic seasonal festival connected with the agricultural year.",
    "nordic": "A traditional Nordic seasonal observance with roots in historical Germanic customs.",
    "statutory": "Statutory public holiday in the indicated jurisdiction.",
    "bank": "Bank holiday in the indicated jurisdiction; not necessarily a general public holiday.",
    "other": "Calendar observance in the indicated jurisdiction.",
    "predicted": "Rule-predicted calendar entry; not officially confirmed.",
    "official": "Calendar entry within a reviewed official scope. Consult the source and scope below.",
    "projected": "Date calculated from the holiday rules. It awaits official confirmation and may change. See the sources and scope below.",
    "excluded": "Outside the reviewed official scope; this entry is not certified by that review.",
    "original": "Original source text",
    "source": "Source: Global Holiday Calendar",
    "regionalStatutory": "Statutory public holiday in parts of the indicated country, not necessarily nationwide.",
    "regionalBank": "Bank holiday in parts of the indicated country; not necessarily a general public holiday.",
    "regionalOther": "Calendar observance in parts of the indicated country."
  },
  "fr": {
    "solarContext": "L’un des 24 termes solaires du calendrier chinois traditionnel.",
    "solarOrigin": "Observations chinoises anciennes du mouvement apparent annuel du Soleil.",
    "solarNonstatutory": "Cette entrée représente le terme solaire, non un jour férié légal.",
    "equinox": "Un équinoxe est le moment où le Soleil franchit l’équateur céleste ; le jour et la nuit durent presque autant.",
    "solstice": "Un solstice marque un extrême annuel de durée du jour ; les saisons sont inversées entre les deux hémisphères.",
    "japanese": "Observance japonaise traditionnelle liée aux saisons et au calendrier.",
    "indian": "L’une des saisons traditionnelles (ritu) du calendrier indien.",
    "celtic": "Fête saisonnière celtique traditionnelle liée au cycle agricole.",
    "nordic": "Observance saisonnière nordique issue de coutumes germaniques historiques.",
    "statutory": "Jour férié légal dans la juridiction indiquée.",
    "bank": "Jour férié bancaire dans la juridiction indiquée, pas nécessairement un jour férié général.",
    "other": "Observance du calendrier dans la juridiction indiquée.",
    "predicted": "Date calculée selon des règles ; non confirmée officiellement.",
    "official": "Entrée dans un périmètre officiel vérifié. Consultez les sources et le périmètre ci-dessous.",
    "projected": "Date calculée selon les règles applicables, en attente de confirmation officielle ; elle peut changer. Consultez les sources et le périmètre ci-dessous.",
    "excluded": "Hors du périmètre officiel vérifié ; cette entrée n’est pas certifiée par cet examen.",
    "original": "Texte original de la source",
    "source": "Source : Global Holiday Calendar",
    "regionalStatutory": "Jour férié légal dans certaines régions du pays indiqué, pas nécessairement dans tout le pays.",
    "regionalBank": "Jour férié bancaire dans certaines régions du pays indiqué, pas nécessairement un jour férié général.",
    "regionalOther": "Observance dans certaines régions du pays indiqué."
  },
  "de": {
    "solarContext": "Einer der 24 Sonnenabschnitte im traditionellen chinesischen Kalender.",
    "solarOrigin": "Alte chinesische Beobachtungen der scheinbaren jährlichen Sonnenbewegung.",
    "solarNonstatutory": "Dieser Eintrag bezeichnet den Sonnenabschnitt, keinen gesetzlichen Feiertag.",
    "equinox": "Eine Tagundnachtgleiche ist der Zeitpunkt, zu dem die Sonne den Himmelsäquator überquert; Tag und Nacht sind etwa gleich lang.",
    "solstice": "Eine Sonnenwende markiert einen jährlichen Extremwert der Tageslänge; auf den beiden Halbkugeln sind die Jahreszeiten entgegengesetzt.",
    "japanese": "Traditioneller japanischer Gedenk- oder Brauchtag im Zusammenhang mit Jahreszeiten und Kalender.",
    "indian": "Eine der traditionellen Jahreszeiten (Ritu) des indischen Kalenders.",
    "celtic": "Traditionelles keltisches Jahreszeitenfest im landwirtschaftlichen Jahreslauf.",
    "nordic": "Traditioneller nordischer Brauchtag mit Wurzeln in historischen germanischen Bräuchen.",
    "statutory": "Gesetzlicher Feiertag im angegebenen Geltungsbereich.",
    "bank": "Bankfeiertag im angegebenen Geltungsbereich, nicht unbedingt ein allgemeiner Feiertag.",
    "other": "Kalendereintrag im angegebenen Geltungsbereich.",
    "predicted": "Nach Kalenderregeln berechnet; nicht offiziell bestätigt.",
    "official": "Eintrag innerhalb eines amtlich überprüften Geltungsbereichs. Siehe Quellen und Umfang unten.",
    "projected": "Nach den Feiertagsregeln berechneter Termin. Die amtliche Bestätigung steht aus; Änderungen sind möglich. Siehe Quellen und Umfang unten.",
    "excluded": "Außerhalb des amtlich überprüften Geltungsbereichs; durch diese Prüfung nicht bestätigt.",
    "original": "Originaltext der Quelle",
    "source": "Quelle: Global Holiday Calendar",
    "regionalStatutory": "Gesetzlicher Feiertag in Teilen des angegebenen Landes, nicht unbedingt landesweit.",
    "regionalBank": "Bankfeiertag in Teilen des angegebenen Landes, nicht unbedingt ein allgemeiner Feiertag.",
    "regionalOther": "Kalendereintrag in Teilen des angegebenen Landes."
  },
  "es": {
    "solarContext": "Uno de los 24 términos solares del calendario chino tradicional.",
    "solarOrigin": "Antiguas observaciones chinas del movimiento anual aparente del Sol.",
    "solarNonstatutory": "Esta entrada representa el término solar, no un festivo legal.",
    "equinox": "Un equinoccio es el momento en que el Sol cruza el ecuador celeste; el día y la noche duran casi lo mismo.",
    "solstice": "Un solsticio marca un extremo anual de la duración del día; las estaciones son opuestas en ambos hemisferios.",
    "japanese": "Conmemoración tradicional japonesa vinculada a las estaciones y al calendario.",
    "indian": "Una de las estaciones tradicionales (ritu) del calendario indio.",
    "celtic": "Fiesta estacional celta tradicional ligada al ciclo agrícola.",
    "nordic": "Conmemoración estacional nórdica con raíces en antiguas costumbres germánicas.",
    "statutory": "Festivo legal en la jurisdicción indicada.",
    "bank": "Festivo bancario en la jurisdicción indicada; no necesariamente un festivo general.",
    "other": "Conmemoración del calendario en la jurisdicción indicada.",
    "predicted": "Fecha calculada según reglas; sin confirmación oficial.",
    "official": "Entrada dentro de un ámbito oficial revisado. Consulte las fuentes y el alcance indicados.",
    "projected": "Fecha calculada según las normas de festivos, pendiente de confirmación oficial; puede cambiar. Consulte las fuentes y el alcance indicados.",
    "excluded": "Fuera del ámbito oficial revisado; esta entrada no está certificada por esa revisión.",
    "original": "Texto original de la fuente",
    "source": "Fuente: Global Holiday Calendar",
    "regionalStatutory": "Festivo legal en algunas regiones del país indicado, no necesariamente en todo el país.",
    "regionalBank": "Festivo bancario en algunas regiones del país indicado, no necesariamente un festivo general.",
    "regionalOther": "Conmemoración en algunas regiones del país indicado."
  },
  "zh-CN": {
    "solarContext": "中国传统历法中的二十四节气之一。",
    "solarOrigin": "源于古代中国对太阳周年视运动的观测。",
    "solarNonstatutory": "此条目表示节气本身，并非法定节假日条目。",
    "equinox": "分点是太阳越过天球赤道的时刻，此时昼夜长度大致相等。",
    "solstice": "至点是一年中日照时长达到极值的天文时刻，南北半球季节相反。",
    "japanese": "日本传统历法中与季节变化有关的时令习俗。",
    "indian": "印度传统历法中的季节（Ritu）之一。",
    "celtic": "与传统农事周期相关的凯尔特时令节日。",
    "nordic": "源于历史上日耳曼习俗的北欧传统时令节日。",
    "statutory": "所示适用地区的法定节假日。",
    "bank": "所示地区的银行假日，不一定属于普遍适用的法定节假日。",
    "other": "所示地区的日历纪念日或文化活动。",
    "predicted": "基于规则预测，尚未经官方确认。",
    "official": "此条目处于已核查的官方范围内，具体依据及范围见下方。",
    "projected": "此日期按放假规则推算，待官方确认，可能会调整，具体依据及范围见下方。",
    "excluded": "此条目不在已核查的官方范围内，不能视为经该核查确认。",
    "original": "来源原文",
    "source": "来源：Global Holiday Calendar",
    "regionalStatutory": "所示国家部分地区的法定节假日，并非必然全国适用。",
    "regionalBank": "所示国家部分地区的银行假日，不一定属于普遍适用的法定节假日。",
    "regionalOther": "所示国家部分地区的日历纪念日或文化活动。"
  },
  "zh-TW": {
    "solarContext": "中國傳統曆法中的二十四節氣之一。",
    "solarOrigin": "源於古代中國對太陽週年視運動的觀測。",
    "solarNonstatutory": "此項目表示節氣本身，並非法定假日項目。",
    "equinox": "分點是太陽越過天球赤道的時刻，此時晝夜長度大致相等。",
    "solstice": "至點是一年中日照時長達到極值的天文時刻，南北半球季節相反。",
    "japanese": "日本傳統曆法中與季節變化有關的時令習俗。",
    "indian": "印度傳統曆法中的季節（Ritu）之一。",
    "celtic": "與傳統農事週期相關的凱爾特時令節日。",
    "nordic": "源於歷史上日耳曼習俗的北歐傳統時令節日。",
    "statutory": "所示適用地區的法定假日。",
    "bank": "所示地區的銀行假日，不一定屬於普遍適用的法定假日。",
    "other": "所示地區的曆法紀念日或文化活動。",
    "predicted": "依據規則預測，尚未獲官方確認。",
    "official": "此項目位於已查核的官方範圍內，具體依據及範圍見下方。",
    "projected": "此日期依放假規則推算，待官方確認，可能會調整，具體依據及範圍見下方。",
    "excluded": "此項目不在已查核的官方範圍內，不能視為經該查核確認。",
    "original": "來源原文",
    "source": "來源：Global Holiday Calendar",
    "regionalStatutory": "所示國家部分地區的法定假日，並非必然全國適用。",
    "regionalBank": "所示國家部分地區的銀行假日，不一定屬於普遍適用的法定假日。",
    "regionalOther": "所示國家部分地區的曆法紀念日或文化活動。"
  },
  "ja": {
    "solarContext": "中国の伝統暦の二十四節気の一つです。",
    "solarOrigin": "古代中国における太陽の年周運動の観測に由来します。",
    "solarNonstatutory": "この項目は節気そのものであり、法定の祝日を示すものではありません。",
    "equinox": "分点とは太陽が天の赤道を横切る時刻で、昼夜の長さがほぼ等しくなります。",
    "solstice": "至点は一年の昼の長さが極値になる天文上の時刻で、南北半球の季節は逆になります。",
    "japanese": "季節の移り変わりや暦に関わる日本の伝統行事です。",
    "indian": "インドの伝統暦の季節（リトゥ）の一つです。",
    "celtic": "農耕の年周期に結び付くケルトの伝統的な季節の祭りです。",
    "nordic": "歴史的なゲルマンの習俗に由来する北欧の伝統行事です。",
    "statutory": "表示された適用地域の法定祝日です。",
    "bank": "表示された地域の銀行休業日であり、一般の法定祝日とは限りません。",
    "other": "表示された地域の暦上の記念日または行事です。",
    "predicted": "暦の規則による予測で、公式に確認されていません。",
    "official": "公式資料に基づき検証した範囲内の項目です。下記の出典と範囲を確認してください。",
    "projected": "祝日規則から算出した日付で、公式確認待ちです。変更される場合があります。下記の出典と範囲を確認してください。",
    "excluded": "公式資料に基づく検証の範囲外であり、今回の検証による確認はされていません。",
    "original": "出典の原文",
    "source": "出典：Global Holiday Calendar",
    "regionalStatutory": "表示された国の一部地域に適用される法定祝日で、全国共通とは限りません。",
    "regionalBank": "表示された国の一部地域の銀行休業日で、一般の法定祝日とは限りません。",
    "regionalOther": "表示された国の一部地域の暦上の記念日または行事です。"
  },
  "ko": {
    "solarContext": "중국 전통 역법의 24절기 중 하나입니다.",
    "solarOrigin": "고대 중국에서 태양의 겉보기 연주 운동을 관측한 데서 유래합니다.",
    "solarNonstatutory": "이 항목은 절기 자체를 뜻하며 법정 공휴일 항목이 아닙니다.",
    "equinox": "분점은 태양이 천구 적도를 지나는 순간으로 낮과 밤의 길이가 거의 같습니다.",
    "solstice": "지점은 낮의 길이가 연중 극값에 이르는 천문학적 순간이며 남북반구의 계절은 반대입니다.",
    "japanese": "계절 변화와 역법에 관련된 일본의 전통 행사입니다.",
    "indian": "인도 전통 역법의 계절(리투) 중 하나입니다.",
    "celtic": "농경의 연간 주기와 관련된 켈트 전통 계절 축제입니다.",
    "nordic": "역사적 게르만 풍습에 뿌리를 둔 북유럽 전통 계절 행사입니다.",
    "statutory": "표시된 적용 지역의 법정 공휴일입니다.",
    "bank": "표시된 지역의 은행 휴일이며 일반 법정 공휴일은 아닐 수 있습니다.",
    "other": "표시된 지역의 달력상 기념일 또는 행사입니다.",
    "predicted": "역법 규칙에 따른 예측이며 공식 확인되지 않았습니다.",
    "official": "공식 자료로 검토한 범위 내의 항목입니다. 아래 출처와 범위를 확인하세요.",
    "projected": "휴일 규칙으로 계산한 날짜이며 공식 확인을 기다리고 있습니다. 변경될 수 있습니다. 아래 출처와 범위를 확인하세요.",
    "excluded": "공식 검토 범위 밖의 항목으로 해당 검토에서 확인되지 않았습니다.",
    "original": "출처 원문",
    "source": "출처: Global Holiday Calendar",
    "regionalStatutory": "표시된 국가의 일부 지역에 적용되는 법정 공휴일이며 전국 공통은 아닐 수 있습니다.",
    "regionalBank": "표시된 국가의 일부 지역 은행 휴일이며 일반 법정 공휴일은 아닐 수 있습니다.",
    "regionalOther": "표시된 국가의 일부 지역에서 기념하는 달력상 행사입니다."
  }
};

export const CURATED_CULTURAL_INFO: Record<string, Record<string, CulturalInfo>> = {
  "zh-CN": {
    "Marks the beginning of the Gregorian calendar year": {
      "origin": "公历及更早的新年传统",
      "significance": "公历新一年的开始",
      "traditions": "烟花、新年愿望、聚会和家庭团聚"
    },
    "Celebrates the birth of Jesus Christ": {
      "origin": "基督教传统",
      "significance": "纪念耶稣基督的诞生",
      "traditions": "互赠礼物、家庭聚餐、圣诞树及教堂礼拜"
    },
    "Commemorates national independence": {
      "origin": "民族独立历史",
      "significance": "纪念国家独立",
      "traditions": "部分地区举行游行、烟花表演和升旗活动"
    },
    "Honours workers and labour rights": {
      "origin": "国际工人运动",
      "significance": "纪念劳动者及劳动权益",
      "traditions": "部分地区举行游行、集会和纪念活动"
    },
    "Celebrates the resurrection of Jesus Christ": {
      "origin": "基督教传统",
      "significance": "纪念耶稣基督复活",
      "traditions": "复活节彩蛋、教堂礼拜和家庭聚会"
    },
    "Beginning of Spring — the first of the 24 solar terms": {
      "origin": "古代中国天文观测",
      "significance": "二十四节气之首，传统春季开始",
      "traditions": "部分地区吃春饼、迎春和安排农事"
    },
    "Spring Equinox — day and night are equal in length": {
      "origin": "古代中国天文观测",
      "significance": "昼夜长度大致相等",
      "traditions": "部分地区有竖蛋、放风筝和踏青习俗"
    },
    "Clear and Bright — tomb sweeping and honouring ancestors": {
      "origin": "古代中国节气与祭祖传统",
      "significance": "缅怀祖先，春日踏青",
      "traditions": "扫墓、祭祖、踏青"
    },
    "Summer Solstice — the longest day of the year": {
      "origin": "古代中国天文观测",
      "significance": "北半球白昼最长",
      "traditions": "部分地区有吃夏至面等时令饮食习俗"
    },
    "Autumn Equinox — harvest time and balance": {
      "origin": "古代中国天文观测",
      "significance": "昼夜长度大致相等，秋收时节",
      "traditions": "各地有不同的秋收和时令习俗"
    },
    "Winter Solstice — the longest night and the return of yang": {
      "origin": "古代中国天文观测",
      "significance": "北半球白昼最短，此后渐长",
      "traditions": "各地有吃饺子、汤圆或团聚等习俗"
    },
    "Seasonal transition — driving away misfortune": {
      "origin": "日本传统时令习俗",
      "significance": "驱除不祥，迎接季节更替",
      "traditions": "撒豆（豆まき）、吃惠方卷"
    },
    "Beginning of spring — the lambing season": {
      "origin": "凯尔特传统",
      "significance": "春季开始及产羔时节",
      "traditions": "点蜡烛、制作布里吉德十字架等"
    },
    "Beginning of summer — a fertility celebration": {
      "origin": "凯尔特传统",
      "significance": "迎接夏季，祈愿生长繁盛",
      "traditions": "篝火、花环及部分现代庆祝活动"
    },
    "Beginning of winter — the harvest ends and ancestors are honoured": {
      "origin": "凯尔特传统",
      "significance": "收获季结束，纪念祖先",
      "traditions": "篝火、占卜和追思祖先"
    }
  },
  "zh-TW": {
    "Marks the beginning of the Gregorian calendar year": {
      "origin": "公曆及更早的新年傳統",
      "significance": "公曆新一年的開始",
      "traditions": "煙火、新年願望、聚會和家庭團聚"
    },
    "Celebrates the birth of Jesus Christ": {
      "origin": "基督宗教傳統",
      "significance": "紀念耶穌基督誕生",
      "traditions": "互贈禮物、家庭聚餐、聖誕樹及教堂禮拜"
    },
    "Commemorates national independence": {
      "origin": "民族獨立歷史",
      "significance": "紀念國家獨立",
      "traditions": "部分地區舉行遊行、煙火表演和升旗活動"
    },
    "Honours workers and labour rights": {
      "origin": "國際工人運動",
      "significance": "紀念勞動者及勞動權益",
      "traditions": "部分地區舉行遊行、集會和紀念活動"
    },
    "Celebrates the resurrection of Jesus Christ": {
      "origin": "基督宗教傳統",
      "significance": "紀念耶穌基督復活",
      "traditions": "復活節彩蛋、教堂禮拜和家庭聚會"
    },
    "Beginning of Spring — the first of the 24 solar terms": {
      "origin": "古代中國天文觀測",
      "significance": "二十四節氣之首，傳統春季開始",
      "traditions": "部分地區吃春餅、迎春和安排農事"
    },
    "Spring Equinox — day and night are equal in length": {
      "origin": "古代中國天文觀測",
      "significance": "晝夜長度大致相等",
      "traditions": "部分地區有立蛋、放風箏和踏青習俗"
    },
    "Clear and Bright — tomb sweeping and honouring ancestors": {
      "origin": "古代中國節氣與祭祖傳統",
      "significance": "緬懷祖先，春日踏青",
      "traditions": "掃墓、祭祖、踏青"
    },
    "Summer Solstice — the longest day of the year": {
      "origin": "古代中國天文觀測",
      "significance": "北半球白晝最長",
      "traditions": "部分地區有吃夏至麵等時令飲食習俗"
    },
    "Autumn Equinox — harvest time and balance": {
      "origin": "古代中國天文觀測",
      "significance": "晝夜長度大致相等，秋收時節",
      "traditions": "各地有不同的秋收和時令習俗"
    },
    "Winter Solstice — the longest night and the return of yang": {
      "origin": "古代中國天文觀測",
      "significance": "北半球白晝最短，此後漸長",
      "traditions": "各地有吃餃子、湯圓或團聚等習俗"
    },
    "Seasonal transition — driving away misfortune": {
      "origin": "日本傳統時令習俗",
      "significance": "驅除不祥，迎接季節更替",
      "traditions": "撒豆（豆まき）、吃惠方卷"
    },
    "Beginning of spring — the lambing season": {
      "origin": "凱爾特傳統",
      "significance": "春季開始及產羔時節",
      "traditions": "點蠟燭、製作布里吉德十字架等"
    },
    "Beginning of summer — a fertility celebration": {
      "origin": "凱爾特傳統",
      "significance": "迎接夏季，祈願生長繁盛",
      "traditions": "營火、花環及部分現代慶祝活動"
    },
    "Beginning of winter — the harvest ends and ancestors are honoured": {
      "origin": "凱爾特傳統",
      "significance": "收穫季結束，紀念祖先",
      "traditions": "營火、占卜和追思祖先"
    }
  },
  "fr": {
    "Marks the beginning of the Gregorian calendar year": {
      "origin": "Calendrier grégorien et traditions plus anciennes du Nouvel An",
      "significance": "Début de la nouvelle année civile",
      "traditions": "Feux d’artifice, bonnes résolutions et réunions familiales"
    },
    "Celebrates the birth of Jesus Christ": {
      "origin": "Tradition chrétienne",
      "significance": "Célèbre la naissance de Jésus-Christ",
      "traditions": "Cadeaux, repas en famille, sapins et offices religieux"
    },
    "Commemorates national independence": {
      "origin": "Histoire de l’indépendance nationale",
      "significance": "Commémore l’indépendance du pays",
      "traditions": "Selon le pays : défilés, feux d’artifice et cérémonies du drapeau"
    },
    "Honours workers and labour rights": {
      "origin": "Mouvement ouvrier international",
      "significance": "Honore les travailleurs et leurs droits",
      "traditions": "Défilés, manifestations et rassemblements selon les pays"
    },
    "Celebrates the resurrection of Jesus Christ": {
      "origin": "Tradition chrétienne",
      "significance": "Célèbre la résurrection de Jésus-Christ",
      "traditions": "Œufs de Pâques, offices et réunions familiales"
    },
    "Beginning of Spring — the first of the 24 solar terms": {
      "origin": "Observations astronomiques chinoises anciennes",
      "significance": "Début du printemps traditionnel, premier des 24 termes solaires",
      "traditions": "Dans certaines régions, galettes de printemps et préparation des travaux agricoles"
    },
    "Spring Equinox — day and night are equal in length": {
      "origin": "Observations astronomiques chinoises anciennes",
      "significance": "Jour et nuit de durées presque égales",
      "traditions": "Dans certaines régions, œufs en équilibre, cerfs-volants et promenades"
    },
    "Clear and Bright — tomb sweeping and honouring ancestors": {
      "origin": "Termes solaires chinois et traditions ancestrales",
      "significance": "Souvenir des ancêtres et promenades printanières",
      "traditions": "Entretien des tombes, hommage aux ancêtres et sorties"
    },
    "Summer Solstice — the longest day of the year": {
      "origin": "Observations astronomiques chinoises anciennes",
      "significance": "Jour le plus long dans l’hémisphère Nord",
      "traditions": "Plats de saison, dont des nouilles dans certaines régions"
    },
    "Autumn Equinox — harvest time and balance": {
      "origin": "Observations astronomiques chinoises anciennes",
      "significance": "Jour et nuit presque égaux, saison des récoltes",
      "traditions": "Usages saisonniers et agricoles variables selon les régions"
    },
    "Winter Solstice — the longest night and the return of yang": {
      "origin": "Observations astronomiques chinoises anciennes",
      "significance": "Jour le plus court dans l’hémisphère Nord, suivi de son allongement",
      "traditions": "Raviolis, tangyuan ou réunions familiales selon les régions"
    },
    "Seasonal transition — driving away misfortune": {
      "origin": "Tradition saisonnière japonaise",
      "significance": "Écarter le malheur au changement de saison",
      "traditions": "Lancer de haricots (mamemaki) et dégustation d’ehomaki"
    },
    "Beginning of spring — the lambing season": {
      "origin": "Tradition celtique",
      "significance": "Début du printemps et saison des agnelages",
      "traditions": "Bougies et croix de Brigitte"
    },
    "Beginning of summer — a fertility celebration": {
      "origin": "Tradition celtique",
      "significance": "Accueil de l’été et célébration de la fécondité",
      "traditions": "Feux de joie, couronnes de fleurs et fêtes modernes"
    },
    "Beginning of winter — the harvest ends and ancestors are honoured": {
      "origin": "Tradition celtique",
      "significance": "Fin des récoltes et souvenir des ancêtres",
      "traditions": "Feux de joie, divination et hommage aux ancêtres"
    }
  },
  "de": {
    "Marks the beginning of the Gregorian calendar year": {
      "origin": "Gregorianischer Kalender und ältere Neujahrsbräuche",
      "significance": "Beginn des neuen Kalenderjahres",
      "traditions": "Feuerwerk, gute Vorsätze und Familientreffen"
    },
    "Celebrates the birth of Jesus Christ": {
      "origin": "Christliche Tradition",
      "significance": "Feiert die Geburt Jesu Christi",
      "traditions": "Geschenke, Familienessen, Weihnachtsbäume und Gottesdienste"
    },
    "Commemorates national independence": {
      "origin": "Geschichte der nationalen Unabhängigkeit",
      "significance": "Gedenkt der Unabhängigkeit des Landes",
      "traditions": "Je nach Land Paraden, Feuerwerk und Flaggenzeremonien"
    },
    "Honours workers and labour rights": {
      "origin": "Internationale Arbeiterbewegung",
      "significance": "Würdigt Arbeitnehmer und ihre Rechte",
      "traditions": "Je nach Land Umzüge, Demonstrationen und Kundgebungen"
    },
    "Celebrates the resurrection of Jesus Christ": {
      "origin": "Christliche Tradition",
      "significance": "Feiert die Auferstehung Jesu Christi",
      "traditions": "Ostereier, Gottesdienste und Familientreffen"
    },
    "Beginning of Spring — the first of the 24 solar terms": {
      "origin": "Alte chinesische astronomische Beobachtungen",
      "significance": "Erster der 24 Sonnenabschnitte, traditioneller Frühlingsbeginn",
      "traditions": "Regional Frühlingspfannkuchen und Vorbereitung der Feldarbeit"
    },
    "Spring Equinox — day and night are equal in length": {
      "origin": "Alte chinesische astronomische Beobachtungen",
      "significance": "Tag und Nacht sind etwa gleich lang",
      "traditions": "Regional Eierbalancieren, Drachensteigen und Ausflüge"
    },
    "Clear and Bright — tomb sweeping and honouring ancestors": {
      "origin": "Chinesische Sonnenabschnitte und Ahnengedenken",
      "significance": "Gedenken an Vorfahren und Frühlingsausflüge",
      "traditions": "Grabpflege, Ahnengedenken und Ausflüge"
    },
    "Summer Solstice — the longest day of the year": {
      "origin": "Alte chinesische astronomische Beobachtungen",
      "significance": "Längster Tag auf der Nordhalbkugel",
      "traditions": "Saisonale Speisen, regional auch Nudeln"
    },
    "Autumn Equinox — harvest time and balance": {
      "origin": "Alte chinesische astronomische Beobachtungen",
      "significance": "Tag und Nacht etwa gleich lang, Erntezeit",
      "traditions": "Regionale Ernte- und Jahreszeitenbräuche"
    },
    "Winter Solstice — the longest night and the return of yang": {
      "origin": "Alte chinesische astronomische Beobachtungen",
      "significance": "Kürzester Tag auf der Nordhalbkugel, danach werden die Tage länger",
      "traditions": "Regional Teigtaschen, Tangyuan oder Familientreffen"
    },
    "Seasonal transition — driving away misfortune": {
      "origin": "Japanischer Jahreszeitenbrauch",
      "significance": "Unglück zum Jahreszeitenwechsel vertreiben",
      "traditions": "Bohnenwerfen (Mamemaki) und Ehomaki-Rollen"
    },
    "Beginning of spring — the lambing season": {
      "origin": "Keltische Tradition",
      "significance": "Frühlingsbeginn und Zeit des Ablammens",
      "traditions": "Kerzen und Brigittenkreuze"
    },
    "Beginning of summer — a fertility celebration": {
      "origin": "Keltische Tradition",
      "significance": "Sommerbeginn und Fruchtbarkeitsfest",
      "traditions": "Lagerfeuer, Blumenkränze und moderne Feiern"
    },
    "Beginning of winter — the harvest ends and ancestors are honoured": {
      "origin": "Keltische Tradition",
      "significance": "Ende der Ernte und Gedenken an Vorfahren",
      "traditions": "Feuer, Weissagung und Ahnengedenken"
    }
  },
  "es": {
    "Marks the beginning of the Gregorian calendar year": {
      "origin": "Calendario gregoriano y tradiciones más antiguas de Año Nuevo",
      "significance": "Comienzo del nuevo año civil",
      "traditions": "Fuegos artificiales, propósitos y reuniones familiares"
    },
    "Celebrates the birth of Jesus Christ": {
      "origin": "Tradición cristiana",
      "significance": "Celebra el nacimiento de Jesucristo",
      "traditions": "Regalos, comidas familiares, árboles navideños y servicios religiosos"
    },
    "Commemorates national independence": {
      "origin": "Historia de la independencia nacional",
      "significance": "Conmemora la independencia del país",
      "traditions": "Según el país, desfiles, fuegos artificiales y ceremonias de bandera"
    },
    "Honours workers and labour rights": {
      "origin": "Movimiento obrero internacional",
      "significance": "Honra a los trabajadores y sus derechos",
      "traditions": "Desfiles, manifestaciones y concentraciones según el país"
    },
    "Celebrates the resurrection of Jesus Christ": {
      "origin": "Tradición cristiana",
      "significance": "Celebra la resurrección de Jesucristo",
      "traditions": "Huevos de Pascua, servicios religiosos y reuniones familiares"
    },
    "Beginning of Spring — the first of the 24 solar terms": {
      "origin": "Antiguas observaciones astronómicas chinas",
      "significance": "Primero de los 24 términos solares, inicio tradicional de la primavera",
      "traditions": "En algunas regiones, tortitas de primavera y preparación agrícola"
    },
    "Spring Equinox — day and night are equal in length": {
      "origin": "Antiguas observaciones astronómicas chinas",
      "significance": "Día y noche de duración casi igual",
      "traditions": "En algunas regiones, equilibrar huevos, volar cometas y pasear"
    },
    "Clear and Bright — tomb sweeping and honouring ancestors": {
      "origin": "Términos solares chinos y tradiciones ancestrales",
      "significance": "Recuerdo de los antepasados y paseos de primavera",
      "traditions": "Limpieza de tumbas, homenaje a los antepasados y excursiones"
    },
    "Summer Solstice — the longest day of the year": {
      "origin": "Antiguas observaciones astronómicas chinas",
      "significance": "Día más largo del hemisferio norte",
      "traditions": "Platos de temporada, incluidos fideos en algunas regiones"
    },
    "Autumn Equinox — harvest time and balance": {
      "origin": "Antiguas observaciones astronómicas chinas",
      "significance": "Día y noche casi iguales, época de cosecha",
      "traditions": "Costumbres agrícolas y estacionales según la región"
    },
    "Winter Solstice — the longest night and the return of yang": {
      "origin": "Antiguas observaciones astronómicas chinas",
      "significance": "Día más corto del hemisferio norte, seguido de días más largos",
      "traditions": "Jiaozi, tangyuan o reuniones familiares según la región"
    },
    "Seasonal transition — driving away misfortune": {
      "origin": "Tradición estacional japonesa",
      "significance": "Aleja la mala fortuna ante el cambio de estación",
      "traditions": "Lanzar habas (mamemaki) y comer ehomaki"
    },
    "Beginning of spring — the lambing season": {
      "origin": "Tradición celta",
      "significance": "Inicio de la primavera y época de partos de ovejas",
      "traditions": "Velas y cruces de Brígida"
    },
    "Beginning of summer — a fertility celebration": {
      "origin": "Tradición celta",
      "significance": "Inicio del verano y celebración de la fertilidad",
      "traditions": "Hogueras, coronas de flores y fiestas modernas"
    },
    "Beginning of winter — the harvest ends and ancestors are honoured": {
      "origin": "Tradición celta",
      "significance": "Fin de las cosechas y recuerdo de los antepasados",
      "traditions": "Hogueras, adivinación y homenaje a los antepasados"
    }
  },
  "ja": {
    "Marks the beginning of the Gregorian calendar year": {
      "origin": "グレゴリオ暦とそれ以前の新年の伝統",
      "significance": "新しい暦年の始まり",
      "traditions": "花火、新年の抱負、家族の集まり"
    },
    "Celebrates the birth of Jesus Christ": {
      "origin": "キリスト教の伝統",
      "significance": "イエス・キリストの誕生を祝う",
      "traditions": "贈り物、家族の食事、クリスマスツリー、礼拝"
    },
    "Commemorates national independence": {
      "origin": "国家独立の歴史",
      "significance": "国の独立を記念する",
      "traditions": "国によって式典、パレード、花火など"
    },
    "Honours workers and labour rights": {
      "origin": "国際的な労働運動",
      "significance": "労働者とその権利をたたえる",
      "traditions": "国によって行進、集会、デモなど"
    },
    "Celebrates the resurrection of Jesus Christ": {
      "origin": "キリスト教の伝統",
      "significance": "イエス・キリストの復活を祝う",
      "traditions": "イースターエッグ、礼拝、家族の集まり"
    },
    "Beginning of Spring — the first of the 24 solar terms": {
      "origin": "古代中国の天文観測",
      "significance": "二十四節気の最初で、暦の上での春の始まり",
      "traditions": "地域によって春餅や農作業の準備"
    },
    "Spring Equinox — day and night are equal in length": {
      "origin": "古代中国の天文観測",
      "significance": "昼夜の長さがほぼ等しくなる",
      "traditions": "地域によって立蛋、凧揚げ、春の行楽"
    },
    "Clear and Bright — tomb sweeping and honouring ancestors": {
      "origin": "中国の節気と祖先祭祀の伝統",
      "significance": "祖先をしのび、春を楽しむ",
      "traditions": "墓参り、祖先供養、春の行楽"
    },
    "Summer Solstice — the longest day of the year": {
      "origin": "古代中国の天文観測",
      "significance": "北半球で一年の昼が最も長い日",
      "traditions": "地域によって麺類などの季節の食事"
    },
    "Autumn Equinox — harvest time and balance": {
      "origin": "古代中国の天文観測",
      "significance": "昼夜の長さがほぼ等しく、収穫の時期",
      "traditions": "地域ごとの収穫や季節の習俗"
    },
    "Winter Solstice — the longest night and the return of yang": {
      "origin": "古代中国の天文観測",
      "significance": "北半球で昼が最も短く、その後は長くなる",
      "traditions": "地域によって餃子、湯円、家族の集まり"
    },
    "Seasonal transition — driving away misfortune": {
      "origin": "日本の伝統的な季節の行事",
      "significance": "季節の変わり目に厄を払う",
      "traditions": "豆まき、恵方巻き"
    },
    "Beginning of spring — the lambing season": {
      "origin": "ケルトの伝統",
      "significance": "春の始まりと子羊の出産期",
      "traditions": "ろうそく、ブリギッドの十字架"
    },
    "Beginning of summer — a fertility celebration": {
      "origin": "ケルトの伝統",
      "significance": "夏の始まりと豊穣の祝い",
      "traditions": "たき火、花冠、現代の祝祭"
    },
    "Beginning of winter — the harvest ends and ancestors are honoured": {
      "origin": "ケルトの伝統",
      "significance": "収穫期の終わりと祖先の追憶",
      "traditions": "たき火、占い、祖先をしのぶ行事"
    }
  },
  "ko": {
    "Marks the beginning of the Gregorian calendar year": {
      "origin": "그레고리력과 더 오래된 새해 전통",
      "significance": "새로운 달력 해의 시작",
      "traditions": "불꽃놀이, 새해 다짐, 가족 모임"
    },
    "Celebrates the birth of Jesus Christ": {
      "origin": "기독교 전통",
      "significance": "예수 그리스도의 탄생을 기념",
      "traditions": "선물, 가족 식사, 성탄 트리, 예배"
    },
    "Commemorates national independence": {
      "origin": "국가 독립의 역사",
      "significance": "국가의 독립을 기념",
      "traditions": "국가에 따라 행진, 불꽃놀이, 국기 행사"
    },
    "Honours workers and labour rights": {
      "origin": "국제 노동 운동",
      "significance": "노동자와 노동권을 기념",
      "traditions": "국가에 따라 행진, 시위, 집회"
    },
    "Celebrates the resurrection of Jesus Christ": {
      "origin": "기독교 전통",
      "significance": "예수 그리스도의 부활을 기념",
      "traditions": "부활절 달걀, 예배, 가족 모임"
    },
    "Beginning of Spring — the first of the 24 solar terms": {
      "origin": "고대 중국의 천문 관측",
      "significance": "24절기의 첫 절기이자 전통적 봄의 시작",
      "traditions": "지역에 따라 춘병을 먹거나 농사 준비"
    },
    "Spring Equinox — day and night are equal in length": {
      "origin": "고대 중국의 천문 관측",
      "significance": "낮과 밤의 길이가 거의 같음",
      "traditions": "지역에 따라 달걀 세우기, 연날리기, 봄나들이"
    },
    "Clear and Bright — tomb sweeping and honouring ancestors": {
      "origin": "중국의 절기와 조상 추모 전통",
      "significance": "조상을 기리고 봄을 즐기는 시기",
      "traditions": "성묘, 조상 추모, 봄나들이"
    },
    "Summer Solstice — the longest day of the year": {
      "origin": "고대 중국의 천문 관측",
      "significance": "북반구에서 낮이 가장 긴 날",
      "traditions": "지역에 따라 국수 등 계절 음식"
    },
    "Autumn Equinox — harvest time and balance": {
      "origin": "고대 중국의 천문 관측",
      "significance": "낮과 밤이 거의 같고 수확하는 시기",
      "traditions": "지역별 수확과 계절 풍습"
    },
    "Winter Solstice — the longest night and the return of yang": {
      "origin": "고대 중국의 천문 관측",
      "significance": "북반구에서 낮이 가장 짧으며 이후 길어짐",
      "traditions": "지역에 따라 만두, 탕위안, 가족 모임"
    },
    "Seasonal transition — driving away misfortune": {
      "origin": "일본 전통 계절 풍습",
      "significance": "계절이 바뀔 때 액운을 물리침",
      "traditions": "콩 뿌리기(마메마키), 에호마키 먹기"
    },
    "Beginning of spring — the lambing season": {
      "origin": "켈트 전통",
      "significance": "봄의 시작과 양이 새끼를 낳는 시기",
      "traditions": "촛불 켜기, 브리기드 십자가 만들기"
    },
    "Beginning of summer — a fertility celebration": {
      "origin": "켈트 전통",
      "significance": "여름의 시작과 풍요를 기원하는 축제",
      "traditions": "모닥불, 꽃관, 현대의 축하 행사"
    },
    "Beginning of winter — the harvest ends and ancestors are honoured": {
      "origin": "켈트 전통",
      "significance": "수확의 끝과 조상을 기리는 시기",
      "traditions": "모닥불, 점치기, 조상 추모"
    }
  }
};
