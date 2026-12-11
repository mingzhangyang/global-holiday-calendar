# 切换前对比:Nager(现状)与数据集候选,2027 年

本文件是切换前的审查材料,不是发布批准。

- **现状**:线上 Worker 今天从 Nager 取到的 2027 年数据,取 `types` 含 `Public` 的记录。抓取时间是 2026-12-11,数据会随 Nager 更新而变化。
- **数据集**:`date-holidays` 3.26.0 生成的候选分片,经过 `worker/dataset.js` 的 `toApiHoliday` 处理,也就是切换后 API 实际返回的形态。只统计 `scope=public`(默认视图)。
- **范围**:H1 的 56 个常用国家。按日期比较,不比较名称。
- **说明**:差异不等于数据集错误。常见原因包括:伊斯兰历和农历节日两边各用估算日期,常差一天;两边对"补休日"和"名义日期"的取舍不同;Nager 把部分地区性假日也算作 public。

## 汇总

- Nager 没有数据的国家:IN、MY、TH、TW。现在这些国家要靠 Calendarific 和计算节日,数据集能直接提供。
- 有"全国性假日在默认视图里消失"的国家:22 个。
- 有新增日期的国家:29 个。
- 地区性公共假日因为改到 `scope=all` 才显示,从默认视图里移走的数量:US 1、CA 8、BR 1、CL 2、GB 6、DE 10、IT 1、ES 21、PT 3、CH 13、AU 12、NZ 10。这是 `toApiHoliday` 的取舍,见下文"待决定"。

## 待决定

1. **地区性公共假日放在哪个视图。** 当前实现只在 `scope=all` 里显示它们。好处是 US 默认视图是 15 天,而不是 76 天;代价是像 GB 的 England 夏季银行假日、AU 和 CH 的州假日,不再出现在默认视图里,而 Nager 现在会显示它们。另一种做法是保留在默认视图并标注地区,但前端目前没有地区标识或地区选择器。
2. **明显缺失的国家需要人工核对后再放行**:KR、RU、PE、TR、SG 的全国性假日缺失较多,见下表。

## 逐国明细

| 国家 | Nager public 天数 | 数据集 public 天数 | 默认视图消失的全国性日期 | 移到 scope=all 的地区日期 | 新增日期 |
|---|---:|---:|---|---:|---|
| US | 12 | 15 | — | 1 | 2027-06-19 Juneteenth; 2027-07-04 Independence Day; 2027-12-25 Christmas Day; 2027-12-31 New Year's Day (substitute day) |
| CA | 19 | 12 | — | 8 | 2027-03-28 Easter Sunday |
| MX | 7 | 7 | 2027-04-30 Labour Day | 0 | 2027-05-01 Labour Day |
| BR | 13 | 10 | 2027-03-28 Easter Sunday (in scope=all); 2027-05-27 Corpus Christi (in scope=all) | 1 | — |
| AR | 16 | 16 | — | 0 | — |
| CL | 19 | 17 | 2027-03-27 Holy Saturday | 2 | 2027-03-28 Easter Sunday |
| CO | 19 | 19 | 2027-07-12 Our Lady of Chiquinquirá Day | 0 | 2027-03-28 Easter Sunday |
| PE | 17 | 13 | 2027-06-07 Battle of Arica and Flag Day; 2027-07-23 Air Force Day; 2027-08-06 Battle of Junin; 2027-12-09 Battle of Ayacucho | 0 | — |
| GB | 13 | 9 | — | 6 | 2027-12-25 Christmas Day; 2027-12-26 Boxing Day |
| IE | 10 | 11 | — | 0 | 2027-03-28 Easter Sunday |
| FR | 11 | 11 | — | 0 | — |
| DE | 19 | 9 | — | 10 | — |
| IT | 14 | 12 | 2027-10-04 St. Francis of Assisi's Day | 1 | — |
| ES | 32 | 11 | — | 21 | — |
| PT | 16 | 13 | — | 3 | — |
| NL | 9 | 9 | — | 0 | — |
| BE | 11 | 10 | 2027-03-28 Easter Sunday (in scope=all) | 0 | — |
| LU | 11 | 11 | — | 0 | — |
| CH | 21 | 11 | — | 13 | 2027-03-28 Easter Sunday; 2027-05-16 Pentecost; 2027-09-19 Federal Day of Thanksgiving, Repentance and Prayer |
| AT | 15 | 15 | — | 0 | — |
| SE | 16 | 12 | 2027-03-28 Easter Sunday (in scope=all); 2027-06-25 Midsummer Eve (in scope=all); 2027-12-24 Christmas Eve (in scope=all); 2027-12-31 New Year's Eve (in scope=all) | 0 | — |
| NO | 11 | 11 | — | 0 | — |
| DK | 10 | 10 | — | 0 | — |
| FI | 15 | 13 | 2027-06-25 Midsummer Eve (in scope=all); 2027-12-24 Christmas Eve (in scope=all) | 0 | — |
| IS | 16 | 16 | — | 0 | — |
| PL | 14 | 14 | — | 0 | — |
| CZ | 13 | 13 | — | 0 | — |
| SK | 13 | 14 | — | 0 | 2027-11-17 Struggle for Freedom and Democracy Day |
| HU | 14 | 13 | 2027-12-24 Christmas Eve (in scope=all) | 0 | — |
| RO | 17 | 16 | 2027-01-02 Day after New Year's Day | 0 | — |
| BG | 13 | 12 | 2027-12-27 Second day of Christmas | 0 | — |
| GR | 14 | 14 | — | 0 | — |
| HR | 14 | 14 | — | 0 | — |
| SI | 15 | 15 | — | 0 | — |
| RS | 10 | 10 | — | 0 | — |
| UA | 11 | 18 | 2027-05-08 Victory day over Nazism in World War II | 0 | 2027-01-02 New Year; 2027-01-04 New Year (substitute day); 2027-05-03 Orthodox Easter; 2027-05-04 Labour Day (substitute day); 2027-05-09 Victory Day; 2027-05-10 Victory Day (substitute day); 2027-06-21 Pentecost; 2027-12-27 Christmas Day |
| RU | 13 | 10 | 2027-01-03 New Year holiday; 2027-01-04 New Year holiday; 2027-01-05 New Year holiday; 2027-01-06 New Year holiday | 0 | 2027-01-08 New Year Holiday |
| TR | 13 | 9 | 2027-03-10 Eid al-Fitr First Day (Tentative Date); 2027-03-11 Eid al-Fitr Second Day (Tentative Date); 2027-03-12 Eid al-Fitr Third Day (Tentative Date); 2027-05-17 Eid al-Adha Second Day (Tentative Date); 2027-05-18 Eid al-Adha Third Day (Tentative Date) | 0 | 2027-03-09 End of Ramadan (Eid al-Fitr) |
| CN | 6 | 15 | — | 0 | 2027-02-05 Spring Festival; 2027-02-07 Spring Festival; 2027-03-08 International Women's Day; 2027-04-05 Qingming Festival; 2027-05-04 Youth Day; 2027-06-01 Children's Day; 2027-08-01 Army Day; 2027-10-02 National Day; 2027-10-03 National Day |
| JP | 16 | 17 | — | 0 | 2027-03-22 Spring Equinox Day (substitute day) |
| KR | 17 | 11 | 2027-02-06 Lunar New Year; 2027-02-09 Lunar New Year; 2027-02-08 Lunar New Year; 2027-05-03 Labour Day; 2027-07-19 Constitution Day; 2027-08-16 Liberation Day; 2027-09-14 Chuseok; 2027-09-16 Chuseok; 2027-10-04 National Foundation Day; 2027-10-11 Hangul Day; 2027-12-27 Christmas Day | 0 | 2027-02-07 Korean New Year; 2027-08-15 Liberation Day; 2027-10-03 National Foundation Day; 2027-10-09 Hangul Day; 2027-12-25 Christmas Day |
| IN | 0 | 6 | — | 0 | 2027-01-26 Republic Day; 2027-03-26 Good Friday; 2027-04-14 Ambedkar Jayanti; 2027-08-15 Independence Day; 2027-10-02 Gandhi Jayanti; 2027-12-25 Christmas Day |
| ID | 8 | 16 | 2027-03-28 Easter Sunday | 0 | 2027-01-05 Laylat al-Mi'raj; 2027-02-06 Chinese New Year; 2027-03-08 Nyepi; 2027-03-09 End of Ramadan (Eid al-Fitr); 2027-03-10 End of Ramadan (Eid al-Fitr); 2027-05-16 Feast of the Sacrifice (Eid al-Adha); 2027-05-20 Vesak Day; 2027-06-06 Islamic New Year; 2027-08-14 Birthday of Muhammad (Mawlid) |
| SG | 11 | 11 | 2027-03-10 Hari Raya Puasa; 2027-05-17 Hari Raya Haji; 2027-05-20 Vesak Day | 0 | 2027-02-07 Chinese New Year; 2027-03-09 Hari Raya Puasa; 2027-05-16 Hari Raya Haji |
| VN | 4 | 7 | — | 0 | 2027-02-05 Vietnamese New Year Holidays; 2027-02-06 Vietnamese New Year; 2027-04-16 Hung Kings Commemorations |
| PH | 18 | 13 | 2027-02-06 Chinese New Year (in scope=all); 2027-03-27 Holy Saturday (in scope=all); 2027-08-21 Ninoy Aquino Day (in scope=all); 2027-10-31 All Saints' Day Eve; 2027-11-01 All Saints' Day (in scope=all); 2027-12-08 Feast of the Immaculate Conception of Mary (in scope=all); 2027-12-24 Christmas Eve (in scope=all); 2027-12-31 Last Day of The Year (in scope=all) | 0 | 2027-03-09 End of Ramadan (Eid al-Fitr); 2027-03-28 Easter Sunday; 2027-05-16 Feast of the Sacrifice (Eid al-Adha) |
| MY | 0 | 16 | — | 0 | 2027-01-01 New Year's Day; 2027-02-06 Chinese New Year; 2027-02-07 Chinese New Year; 2027-02-08 Chinese New Year (substitute day); 2027-02-24 Day of Nuzul Al-Quran; 2027-03-09 End of Ramadan (Eid al-Fitr); 2027-03-10 End of Ramadan (Eid al-Fitr); 2027-05-01 Labour Day; 2027-05-16 Feast of the Sacrifice (Eid al-Adha); 2027-06-06 Islamic New Year; 2027-06-07 Yang di-Pertuan Agong's Birthday; 2027-08-14 Birthday of Muhammad (Mawlid); 2027-08-31 Independence Day; 2027-09-16 Malaysia Day; 2027-10-28 Deepavali; 2027-12-25 Christmas Day |
| TH | 0 | 14 | — | 0 | 2027-01-01 New Year's Day; 2027-04-06 Chakri Memorial Day; 2027-04-13 Songkran Festival; 2027-04-14 Songkran Festival; 2027-04-15 Songkran Festival; 2027-05-04 Coronation Day; 2027-06-03 Queen Suthida's Birthday; 2027-07-28 King's Birthday; 2027-08-12 The Queen Mother's Birthday; 2027-10-13 King Bhumibol Adulyadej Memorial Day; 2027-10-23 King Chulalongkorn Day; 2027-12-05 King Bhumibol Adulyadej's Birthday; 2027-12-10 Constitution Day; 2027-12-31 New Year's Eve |
| HK | 17 | 17 | — | 0 | — |
| TW | 0 | 16 | — | 0 | 2027-01-01 Founding of the Republic of China; 2027-02-05 Chinese New Year's Eve; 2027-02-06 Chinese New Year; 2027-02-07 The second day of the Chinese New Year; 2027-02-08 The third day of the Chinese New Year; 2027-02-09 The forth day of the Chinese New Year; 2027-02-10 Chinese New Year Holiday; 2027-02-28 Peace Memorial Day; 2027-03-01 Peace Memorial Day (substitute day); 2027-04-04 Children's Day; 2027-04-05 Children's Day (substitute day); 2027-06-09 Dragon Boat Festival; 2027-09-15 Mid-Autumn Festival; 2027-10-10 National Day / Double Tenth Day; 2027-10-11 National Day / Double Tenth Day (substitute day); 2027-12-31 Founding of the Republic of China (substitute day) |
| AU | 21 | 11 | — | 12 | 2027-12-25 Christmas Day; 2027-12-26 Boxing Day |
| NZ | 21 | 16 | — | 10 | 2027-01-02 Day after New Year's Day; 2027-02-06 Waitangi Day; 2027-04-25 ANZAC Day; 2027-12-25 Christmas Day; 2027-12-26 Boxing Day |
| ZA | 12 | 14 | — | 0 | 2027-03-21 Human Rights Day; 2027-12-26 Day of Goodwill |
| MA | 11 | 12 | 2027-01-14 Amazigh New Year; 2027-10-31 Unity Day | 0 | 2027-03-09 End of Ramadan (Eid al-Fitr); 2027-05-16 Feast of the Sacrifice (Eid al-Adha); 2027-06-06 Islamic New Year |
| EG | 10 | 12 | 2027-06-10 Islamic New Year; 2027-07-01 June 30 Revolution | 0 | 2027-03-09 End of Ramadan (Eid al-Fitr); 2027-05-16 Feast of the Sacrifice (Eid al-Adha); 2027-06-06 Islamic New Year; 2027-06-30 30 June Day |
| NG | 7 | 16 | 2027-12-27 Christmas Day | 0 | 2027-03-09 Id el Fitr; 2027-05-01 Worker's Day; 2027-05-16 Id el Kabir; 2027-05-27 Children's Day; 2027-06-06 Islamic New Year; 2027-06-14 Democracy Day (substitute day); 2027-08-14 Birthday of Muhammad (Mawlid); 2027-11-01 National Youth Day; 2027-12-25 Christmas Day; 2027-12-26 Boxing Day |

复现:用候选生成结果,运行 Worker 的 `toApiHoliday`,再与 `https://date.nager.at/api/v3/PublicHolidays/2027/<国家>` 比较。
