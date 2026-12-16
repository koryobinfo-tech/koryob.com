const API_BASE = '/api';
const languageStorageKey = 'lazzatLanguage';
const translationsToRussian = {
    ' | Бургер ва Фастфуд': ' | Бургеры и фастфуд',
    'Фастфуд & Бургер': 'Фастфуд и бургеры',
    'Расонидани ройгон барои супоришҳои болотар аз 100 сомонӣ!': 'Бесплатная доставка при заказе от 100 сомони!',
    'Меню': 'Меню',
    'Дар бораи мо': 'О нас',
    'Отзывҳо': 'Отзывы',
    'Тамос': 'Контакты',
    'Ҷустуҷӯи хӯрок...': 'Найти блюдо...',
    'Ворид шудан': 'Войти',
    'Ворид шудан ё сабти ном': 'Войти или зарегистрироваться',
    'Фармоишҳои ман': 'Мои заказы',
    'Сабад': 'Корзина',
    'РЕКЛАМА': 'РЕКЛАМА',
    'Рекламаҳои шарикон': 'Реклама партнеров',
    'Рекламаи пешина': 'Предыдущая реклама',
    'Рекламаи навбатӣ': 'Следующая реклама',
    'Интихоби реклама': 'Выбор рекламы',
    'Расонидан дар 25 дақиқа': 'Доставка за 25 минут',
    'Беҳтарин': 'Лучшие',
    'Бургерҳо': 'Бургеры',
    'ва Питтсаҳо дар шаҳри шумо!': 'и пицца в вашем городе!',
    'Тайёр намудани хӯрокҳо бо гӯшти тозаи ҳалол, панири хушсифат, соусҳои махсус ва таомҳои гарм, ба ҳадди худ самаранок.': 'Готовим из свежего халяльного мяса, качественного сыра, фирменных соусов и подаём блюда горячими.',
    'Супориш додан': 'Заказать',
    'Бештар дар бораи мо': 'Подробнее о нас',
    '100% ҳалол': '100% халяль',
    'Расонидан тез': 'Быстрая доставка',
    'Бургери Лаззат': 'Бургер «Лаззат»',
    'Бестселлери ҳафта': 'Хит недели',
    'Бургери Шоҳона': 'Королевский бургер',
    'Менюи босифат': 'Вкусное меню',
    'Интихоби хӯрокҳои писандида': 'Выберите любимые блюда',
    'Чаро': 'Почему',
    'Гарм, тоза ва бо муҳаббати ҳақиқӣ': 'Готовим горячим, свежим и с душой',
    'Маҳсулоти тозаву ҳалол': 'Свежие халяльные продукты',
    'Аз гӯшти тоза, сабзавот, панир ва соусҳои махсус тайёр карда мешавад.': 'Готовим из свежего мяса, овощей, сыра и фирменных соусов.',
    'Расонидани зуд': 'Быстрая доставка',
    'Беҳтарин тайёркунӣ ва расонидани дарозмуддати хурок ҳамчун стандарт.': 'Быстро готовим и доставляем каждый заказ.',
    'Хизматрасонии дилхоҳ': 'Заботливый сервис',
    'Барои ҳар фармоиш ба шумо эҳтиром, касирӣ ва тафтишоти бештар дода мешавад.': 'Относимся к каждому заказу с заботой и вниманием.',
    'Фармоишҳои анҷомёфта': 'Выполненные заказы',
    'Реҷаи муштариён': 'Оценка клиентов',
    'Вақти расонидан': 'Время доставки',
    'Хизматрасонии онлайн': 'Онлайн-поддержка',
    'Отзывҳои муштариён': 'Отзывы клиентов',
    'Фикри мизоҷони мо': 'Мнение наших клиентов',
    'Панели отзывҳо': 'Отзывы покупателей',
    'Отзывҳои ҳақиқии клиентҳо баъд аз қабул кардани заказ дар ин ҷо пайдо мешаванд.': 'Здесь появляются отзывы покупателей после получения заказа.',
    'Бургерҳо хеле хушкӯбанд. Тоза, ранги хуб ва хидди зебо. Ҳуқуқи супориш ҳам рост расид.': 'Бургеры очень вкусные, свежие и красиво поданы. Заказ доставили вовремя.',
    'Аз лаҳзаи аввал ба сайти шумо дилбаста шудам. Питтса ва фри хеле баланде, пайгирӣ низ хуб буд.': 'С первого взгляда понравился ваш сайт. Пицца и картофель фри отличные, доставка тоже.',
    'Дастур ва хидматрасонии барном аз навтарафӣ хуб аст. Баъзе пешниҳодҳои аксия низ хеле ҷолибанд.': 'Еда и обслуживание отличные. Акционные предложения тоже очень интересные.',
    '«Бургерҳо хеле хушкӯбанд. Тоза, ранги хуб ва хидди зебо. Ҳуқуқи супориш ҳам рост расид.»': '«Бургеры очень вкусные, свежие и красиво поданы. Заказ доставили вовремя.»',
    '«Аз лаҳзаи аввал ба сайти шумо дилбаста шудам. Питтса ва фри хеле баланде, пайгирӣ низ хуб буд.»': '«С первого взгляда понравился ваш сайт. Пицца и картофель фри отличные, доставка тоже.»',
    '«Дастур ва хидматрасонии барном аз навтарафӣ хуб аст. Баъзе пешниҳодҳои аксия низ хеле ҷолибанд.»': '«Еда и обслуживание отличные. Акционные предложения тоже очень интересные.»',
    'Бо мо дар алоқа бошед': 'Оставайтесь на связи',
    'Хабарҳо, аксияҳо ва фармоишҳои нав': 'Новости, акции и новые предложения',
    'Шабакаҳои иҷтимоии Лаззат Фастфуд': 'Социальные сети «Лаззат Фастфуд»',
    'Ҳамаи ҳуқуқҳо ҳифз шудаанд.': 'Все права защищены.',
    'Сабади харид': 'Корзина покупок',
    'Ҷамъулҷамъ:': 'Итого:',
    'Пайгирии фармоиши ман': 'Отследить мой заказ',
    'Супориш додан': 'Оформить заказ',
    'Пайгирии зиндаи фармоиш': 'Отслеживание заказа',
    'Пайгирии фармоиш': 'Отслеживание заказа',
    'Лаззат': 'Лаззат',
    'Шумо': 'Вы',
    'Гирифтам': 'Получил(а)',
    'Фикри худро нависед': 'Оставьте отзыв',
    'Шарҳи шумо (ихтиёрӣ)': 'Ваш отзыв (необязательно)',
    'Фиристодани отзыв': 'Отправить отзыв',
    'Сабти ном': 'Регистрация',
    'Бақайдгирии муштарӣ': 'Регистрация клиента',
    'Ном': 'Имя',
    'Рақами телефон': 'Номер телефона',
    'Телефон': 'Телефон',
    'Ҷои зист': 'Адрес',
    'Суроға': 'Адрес',
    'Пароли дилхоҳ': 'Пароль',
    'Регистрация кардан': 'Зарегистрироваться',
    'Ҳисоби нав эҷод кунед': 'Создать аккаунт',
    'Аллакай ҳисоб доред? Ворид шавед': 'Уже есть аккаунт? Войдите',
    'Паролро фаромӯш кардед?': 'Забыли пароль?',
    'Барқарор кардани парол': 'Восстановление пароля',
    'Рақами телефони дар ҳисоб сабтшударо ворид кунед. Барои санҷиши маҳаллӣ рамз дар ҳамин ҷо нишон дода мешавад; SMS-и воқеӣ ҳоло танзим нашудааст.': 'Введите номер телефона, указанный в аккаунте. Для локальной проверки код будет показан здесь; настоящая SMS пока не настроена.',
    'Гирифтани рамзи санҷишӣ': 'Получить проверочный код',
    'Рамзи 6-рақама': '6-значный код',
    'Пароли нав (камаш 12 аломат)': 'Новый пароль (не менее 12 символов)',
    'Сабти пароли нав': 'Сохранить новый пароль',
    'Бозгашт ба воридшавӣ': 'Вернуться ко входу',
    'Дар реҷаи санҷиши маҳаллӣ рамзи барқароркунӣ нишон дода мешавад. Он пас аз 10 дақиқа беэътибор мешавад.': 'В локальном режиме проверки код восстановления показан ниже. Он истечёт через 10 минут.',
    'Агар барои ин рақам ҳисоб бошад, рамзи барқароркунӣ дастрас мешавад.': 'Если аккаунт с этим номером существует, код восстановления будет доступен.',
    'Дар реҷаи маҳаллӣ рамзи санҷишӣ:': 'Проверочный код локального режима:',
    'Парол нав карда шуд. Акнун бо пароли нав ворид шавед.': 'Пароль изменён. Теперь войдите с новым паролем.',
    'Пароли нав бояд аз 12 то 128 аломат дошта бошад.': 'Новый пароль должен содержать от 12 до 128 символов.',
    'Рақам ё рамзи барқароркунӣ нодуруст аст ё муҳлаташ гузаштааст.': 'Номер или код восстановления неверен либо срок его действия истёк.',
    'Дархости рамз иҷро нашуд.': 'Не удалось запросить код.',
    'Парол иваз карда нашуд. Баъдтар кӯшиш кунед.': 'Не удалось изменить пароль. Попробуйте позже.',
    'Парол нав карда нашуд. Баъдтар кӯшиш кунед.': 'Не удалось сохранить новый пароль. Попробуйте позже.',
    'Баҳо аз 1 то 5 ситора': 'Оценка от 1 до 5 звёзд',
    'Нақдӣ ба курьер ҳангоми расонидан': 'Наличными курьеру при доставке',
    'Пули фармоишро ҳангоми гирифтани он ба курьер супоред.': 'Передайте оплату курьеру при получении заказа.',
    'Нақдӣ ҳангоми расонидан': 'Наличными при доставке',
    'Пардохт ба курьер ҳангоми гирифтани фармоиш.': 'Оплата курьеру при получении заказа.',
    'Нақдӣ — ҳангоми гирифтани фармоиш ба курьер супоред': 'Наличными — передайте курьеру при получении заказа.',
    'Отзив сабт нашуд. Баъдтар кӯшиш кунед.': 'Не удалось сохранить отзыв. Попробуйте позже.',
    '1 ситора': '1 звезда',
    '2 ситора': '2 звезды',
    '3 ситора': '3 звезды',
    '4 ситора': '4 звезды',
    '5 ситора': '5 звёзд',
    'Ҳоло ягон отзыв сабт нашудааст. Баъди гирифтани фармоиш метавонед фикри худро гузоред.': 'Пока нет отзывов. Вы сможете оставить отзыв после получения заказа.',
    'Барқароркунии парол ҳоло дастрас нест. Хидмати SMS танзим нашудааст.': 'Восстановление пароля пока недоступно. Сервис SMS не настроен.',
    'Ҳисоби муштарӣ': 'Аккаунт покупателя',
    'Пӯшидан': 'Закрыть',
    'Баромадан аз ҳисоб': 'Выйти из аккаунта',
    'Пардохти фармоиш': 'Оформление заказа',
    'Маълумоти фармоиш': 'Данные заказа',
    'Усули пардохт': 'Способ оплаты',
    'Интихоб кунед': 'Выберите',
    'Кушодани ҳамён': 'Открыть кошелёк',
    'Баъд аз гузаронидани пул чекро ба WhatsApp фиристед. Заказ баъд аз тасдиқи админ қабул мешавад.': 'После оплаты отправьте чек в WhatsApp. Заказ будет принят после подтверждения администратором.',
    'Тасдиқ кардани фармоиш': 'Подтвердить заказ',
    'Ҳама': 'Все',
    'Питтса': 'Пицца',
    'Снакҳо': 'Закуски',
    'Нӯшокиҳо': 'Напитки',
    'Комбо': 'Комбо',
    'Аксияи махсус': 'Специальная акция',
    'Аксия': 'Акция',
    'Бештар фаҳм': 'Подробнее',
    'Интихоби файл': 'Выбрать файл',
    'Танҳо GIF, MP4 ё WebM иҷозат аст.': 'Разрешены только GIF, MP4 или WebM.',
    'Болҳои тез': 'Острые крылышки',
    'Картошка Фри': 'Картофель фри',
    'Хунук ва тароватбахш': 'Холодный и освежающий',
    'Ду котлети гӯшти гов бо Чеддар': 'Две говяжьи котлеты с чеддером',
    'Котлети калон, бекон ва соуси махсус': 'Большая котлета, бекон и фирменный соус',
    'Пепперони ва панири Моцарелла': 'Пепперони и сыр моцарелла',
    'Тиллоӣ, гарм ва хрусткунанда': 'Золотистый, горячий и хрустящий',
    'Машҳур': 'Популярное',
    'Нав': 'Новинка',
    'Бестселлер': 'Хит продаж',
    'Бургер, фри ва нӯшокӣ': 'Бургер, фри и напиток',
    'Гӯшти мурғи нарм дар қабати хӯришӣ': 'Нежное куриное мясо в хрустящей панировке',
    'дона бо соуси хонагӣ': 'с домашним соусом',
    'Фастфуд': 'Фастфуд',
    'Расонидани ройгон барои': 'Бесплатная доставка при',
    'супоришҳои болотар аз 100 сомонӣ!': 'заказе от 100 сомони!',
    'Дар бораи': 'О нас',
    ' мо': ' нас',
    'Шаҳри Душанбе': 'Город Душанбе',
    '12k+': '12k+',
    '4.9/5 баҳо': 'Оценка 4.9/5',
    '25 дақиқа': '25 минут',
    '30 мин': '30 мин',
    'Тезтар фармоиш диҳед': 'Заказывайте быстрее',
    'Барои дастрасии зудтар, дар WhatsApp ё Telegram бо мо тамос шавед.': 'Для быстрого заказа свяжитесь с нами в WhatsApp или Telegram.',
    'Ҳисоби муштарӣ': 'Аккаунт покупателя',
    'Рақами ҳамён:': 'Номер кошелька:',
    'Рақами карта:': 'Номер карты:',
    'Реквизити ин усул ҳоло дар админ ворид нашудааст.': 'Реквизиты этого способа пока не указаны.',
    'Супоришҳои ман': 'Мои заказы',
    'Чек ва ҷузъиёти фармоиш': 'Чек и детали заказа',
    'Тахфиф:': 'Скидка:',
    'Расонидан:': 'Доставка:',
    'Рӯйхати маҳсулот дастрас нест.': 'Список товаров недоступен.',
    'Номаълум': 'Неизвестно',
    'Фармоиш ба ошхона фиристода шуд. Интизори қабул ҳастем.': 'Заказ отправлен на кухню. Ожидаем подтверждения.',
    'Ин фармоиш бекор карда шуд.': 'Этот заказ отменён.',
    'Аввал ба фармоиш баҳо диҳед': 'Сначала оцените заказ',
    'Ташаккур барои фикри шумо!': 'Спасибо за ваш отзыв!',
    'Ташаккур! Отзыви шумо қабул шуд.': 'Спасибо! Ваш отзыв принят.',
    'Гирифтани фармоиш тасдиқ шуд': 'Получение заказа подтверждено',
    'Амалиёт иҷро нашуд': 'Не удалось выполнить действие.',
    'Отзыв фиристода нашуд': 'Не удалось отправить отзыв.',
    'Аввал ба сабад маҳсулот илова кунед': 'Сначала добавьте товары в корзину.',
    'Барои фармоиш аввал ба ҳисоби худ ворид шавед.': 'Чтобы оформить заказ, сначала войдите в аккаунт.',
    'Ном, телефон ва суроға бояд пур карда шаванд.': 'Заполните имя, телефон и адрес.',
    'Барои идома ба ҳисоби худ ворид шавед.': 'Войдите в аккаунт, чтобы продолжить.',
    'Усули пардохтро интихоб кунед.': 'Выберите способ оплаты.',
    'Фармоиш қабул нашуд': 'Не удалось принять заказ.',
    'Сервер дастрас нест. Пайвастшавиро санҷида, аз нав кӯшиш кунед.': 'Сервер недоступен. Проверьте подключение и попробуйте ещё раз.',
    'Реєстрация иҷро нашуд': 'Не удалось зарегистрироваться.',
    'Таърихи фармоишҳо бор нашуд.': 'Не удалось загрузить историю заказов.',
    'Пайвастшавӣ ба сервер имкон надорад.': 'Не удалось подключиться к серверу.',
    'Сессияи шумо ба анҷом расид. Аз нав ворид шавед.': 'Сеанс завершён. Войдите снова.',
    'Пардохт оғоз нашуд.': 'Не удалось начать оплату.',
    'Дархости пардохт қабул шуд.': 'Запрос на оплату принят.',
    'Пардохт ҳоло дастрас нест.': 'Оплата сейчас недоступна.',
    'Аз ҳисоб баромадан ноком шуд.': 'Не удалось выйти из аккаунта.',
    'Шумо аз ҳисоб баромадед.': 'Вы вышли из аккаунта.',
    'Фармоиш ёфт нашуд': 'Заказ не найден.',
    'Фармоиш бор нашуд.': 'Не удалось загрузить заказ.',
    'Ин фармоиш бекор карда шуд.': 'Этот заказ отменён.',
    'Фармоиш ба ошхона фиристода шуд. Интизори қабул ҳастем.': 'Заказ отправлен на кухню. Ожидаем подтверждения.',
    'Ташаккур барои фикри шумо!': 'Спасибо за ваш отзыв!',
    'Ташаккур! Отзыви шумо қабул шуд.': 'Спасибо! Ваш отзыв принят.',
    'Гирифтани фармоиш тасдиқ шуд': 'Получение заказа подтверждено',
    'Аввал ба фармоиш баҳо диҳед': 'Сначала оцените заказ.',
    'Ном, телефон ва парол бояд пур карда шаванд': 'Заполните имя, телефон и пароль.',
    'Ворид шудан иҷро нашуд': 'Не удалось войти.',
    'Шумо бомуваффақият ворид шудед': 'Вы успешно вошли.',
    'Регистрация карда шуд. Хуш омадед!': 'Вы зарегистрированы. Добро пожаловать!',
    'Файли интихоб нашудааст': 'Файл не выбран',
    'Файли қаблӣ нигоҳ дошта мешавад': 'Сохранится предыдущий файл',
    'Оғоз шуд': 'Начат',
    'Интизор': 'Ожидание',
    'Қабул': 'Принят',
    'Баҳо': 'Оценка',
    'чек барои фармоиши': 'чек для заказа',
    'Шаҳри Хуҷанд': 'Город Худжанд',
    'Фикри худро нависед': 'Оставьте отзыв',
    'Хизматрасонӣ': 'Обслуживание',
    'Реклама': 'Реклама',
    'Аксияи махсус': 'Специальная акция',
    'Маҳсулоти нав': 'Новые товары',
    'Илова кунед': 'Добавьте',
    'Фармоиш диҳед': 'Оформить заказ',
    'Телефони шумо': 'Ваш телефон',
    'Ҷустуҷӯ': 'Поиск',
    'Ҳамён': 'Кошелёк',
    'Бепул': 'Бесплатно',
    'Мин': 'Мин',
    'Клиенти мо': 'Наш клиент',
    'Отзыв гузошта нашудааст': 'Отзыв не оставлен',
    'Ном, телефон ва парол бояд пур карда шаванд': 'Заполните имя, телефон и пароль.',
    'Ворид шудан иҷро нашуд': 'Не удалось войти.',
    'Шумо бомуваффақият ворид шудед': 'Вы успешно вошли.',
    'Регистрация карда шуд. Хуш омадед!': 'Вы зарегистрированы. Добро пожаловать!',
    'Танҳо GIF, MP4 ё WebM иҷозат аст.': 'Разрешены только GIF, MP4 или WebM.',
    'Файли интихоб нашудааст': 'Файл не выбран',
    'Файли қаблӣ нигоҳ дошта мешавад': 'Сохранится предыдущий файл',
    'Тоҷикӣ': 'Тоҷикӣ',
    'Русский': 'Русский',
    'Интихоби забон': 'Выбор языка',
    'Рӯз': 'День',
    'Шаб': 'Ночь',
    'Ба ҳолати рӯзона гузаштан': 'Переключить на дневной режим',
    'Ба ҳолати шабона гузаштан': 'Переключить на ночной режим',
    'Хуш омадед!': 'Добро пожаловать!',
    'Клиент': 'Клиент',
    'Парол': 'Пароль',
    'Корзина': 'Корзина',
    'Навсозии фармоиши': 'Статус заказа',
    'История фармоиш': 'История заказов',
    'Рекламаи': 'Реклама',
    'Фастфуд & Бургер': 'Фастфуд и бургеры',
    'Боло': 'Наверх',
    'Маҳсулот ёфт нашуд.': 'Блюда не найдены.',
    'Регистрация': 'Регистрация',
    'Интихоби файл': 'Выбрать файл',
    'Нест кардан': 'Удалить',
    'Маҳсулот ёфт нашуд.': 'Блюда не найдены.',
    'Сабад ҳоло холӣ аст.': 'Корзина пока пуста.',
    'Аз меню чизе интихоб кунед.': 'Выберите что-нибудь из меню.',
    'Аввал ба сабад маҳсулот илова кунед': 'Сначала добавьте товары в корзину',
    'Барои фармоиш аввал ба ҳисоби худ ворид шавед.': 'Чтобы оформить заказ, сначала войдите в аккаунт.',
    'Ном, телефон ва суроға бояд пур карда шаванд.': 'Заполните имя, телефон и адрес.',
    'Барои идома ба ҳисоби худ ворид шавед.': 'Войдите в аккаунт, чтобы продолжить.',
    'Усули пардохтро интихоб кунед.': 'Выберите способ оплаты.',
    'Фармоиш қабул нашуд': 'Не удалось принять заказ.',
    'Сервер дастрас нест. Пайвастшавиро санҷида, аз нав кӯшиш кунед.': 'Сервер недоступен. Проверьте подключение и попробуйте ещё раз.',
    'Реєстрация иҷро нашуд': 'Не удалось зарегистрироваться.',
    'Нест кардан': 'Удалить',
    'Интизорӣ': 'Ожидает',
    'Интизори пардохт': 'Ожидает оплаты',
    'Пардохт шуд': 'Оплачено',
    'Пардохт ноком шуд': 'Ошибка оплаты',
    'Ҳисобнома гузаштааст': 'Срок счёта истёк',
    'Пардохт бекор шуд': 'Оплата отменена',
    'Такрори пардохт': 'Повторить оплату',
    'Пардохт кардан': 'Оплатить',
    'Фармоиш': 'Заказ',
    'Пардохт:': 'Оплата:',
    'Маҳсулот': 'Товар',
    'Рӯйхати маҳсулот дастрас нест.': 'Список товаров недоступен.',
    'Ҳамагӣ:': 'Всего:',
    'Фаъол': 'Активные',
    'Анҷомшуда': 'Завершённые',
    'Бекоршуда': 'Отменённые',
    'Ҳоло фармоише надоред.': 'У вас пока нет заказов.',
    'Статусҳо ҳангоми кушода будани ин саҳифа ҳар 15 сония нав мешаванд.': 'Статусы обновляются каждые 15 секунд, пока эта страница открыта.',
    'Таърихи фармоишҳо бор нашуд.': 'Не удалось загрузить историю заказов.',
    'Пайвастшавӣ ба сервер имкон надорад.': 'Не удалось подключиться к серверу.',
    'Сессияи шумо ба анҷом расид. Аз нав ворид шавед.': 'Сеанс завершён. Войдите снова.',
    'Пардохт оғоз нашуд.': 'Не удалось начать оплату.',
    'Дархости пардохт қабул шуд.': 'Запрос на оплату принят.',
    'Пардохт ҳоло дастрас нест.': 'Оплата сейчас недоступна.',
    'Аз ҳисоб баромадан ноком шуд.': 'Не удалось выйти из аккаунта.',
    'Шумо аз ҳисоб баромадед.': 'Вы вышли из аккаунта.',
    'Фармоиш ёфт нашуд': 'Заказ не найден.',
    'Фармоиш бор нашуд.': 'Не удалось загрузить заказ.',
    'Ин фармоиш бекор карда шуд.': 'Этот заказ отменён.',
    'Фармоиш ба ошхона фиристода шуд. Интизори қабул ҳастем.': 'Заказ отправлен на кухню. Ожидаем подтверждения.',
    'Қабул шуд': 'Принят',
    'Дар тайёркунӣ': 'Готовится',
    'Дар роҳ': 'В пути',
    'Расонида шуд': 'Доставлен',
    'Бекор шуд': 'Отменён',
    'Илов кардани': 'Добавить',
    'Ёфт нашуд': 'Не найдено',
    'Пардохт': 'Оплата',
    'Номаълум': 'Неизвестно',
    'Фармоиш сабт шуд': 'Заказ оформлен',
    'сомонӣ': 'сомони',
    'Шаҳри Душанбе': 'Город Душанбе',
    'Мазори шабона': 'Ночной рынок',
    'Клиент': 'Клиент',
    'Клиенти мо': 'Наш клиент',
    'Отзыв гузошта нашудааст': 'Отзыв не оставлен',
    'Бургери Шоҳона': 'Королевский бургер',
    'Лаззат Дубли': 'Лаззат Дабл',
    'Питтса Пепперони': 'Пицца «Пепперони»',
    'Кока-Кола 0.5л': 'Кока-Кола 0,5 л',
    'Комбо Лаззат': 'Комбо «Лаззат»',
    'Наггетс': 'Наггетсы'
};
const localizedTextSources = new WeakMap();
const localizedAttributeSources = new WeakMap();
let currentLanguage = localStorage.getItem(languageStorageKey) === 'ru' ? 'ru' : 'tg';

function localizeText(value) {
    const leading = value.match(/^\s*/)?.[0] || '';
    const trailing = value.match(/\s*$/)?.[0] || '';
    const text = value.trim().replace(/\s+/g, ' ');
    if (!text || currentLanguage === 'tg') return value;
    let localized = translationsToRussian[text] || text;
    localized = localized
        .replace(/^Фармоиши #(.+) сабт шуд: (.+) сомонӣ$/, 'Заказ №$1 оформлен: $2 сомони')
        .replace(/^Навсозии фармоиши #(.+): (.+)$/, (_, id, status) => `Статус заказа №${id}: ${translationsToRussian[status] || status}`)
        .replace(/^Фармоиш #(.+) • ([\d.,]+) сомонӣ$/, 'Заказ №$1 • $2 сомони')
        .replace(/^Фармоиш #(.+)$/, 'Заказ №$1')
        .replace(/^(.+) ба сабад илова шуд$/, (_, name) => `${translationsToRussian[name] || name} добавлен в корзину`)
        .replace(/^Илова кардани (.+)$/, (_, name) => `Добавить: ${translationsToRussian[name] || name}`)
        .replace(/^Намоиши рекламаи (\d+): (.+)$/, 'Показать рекламу $1: $2')
        .replace(/^Чек ва ҷузъиёти фармоиш$/, 'Чек и детали заказа')
        .replace(/^Тахфиф: ([\d.,]+) сомонӣ$/, 'Скидка: $1 сомони')
        .replace(/^Расонидан: ([\d.,]+) сомонӣ$/, 'Доставка: $1 сомони')
        .replace(/^Ҳамагӣ: ([\d.,]+) сомонӣ$/, 'Итого: $1 сомони')
        .replace(/^(.+) × (\d+)$/, (_, name, quantity) => `${translationsToRussian[name] || name} × ${quantity}`)
        .replace(/^Чаро (.+)\?$/, 'Почему $1?')
        .replace(/^Шабакаҳои иҷтимоии (.+) Фастфуд$/, 'Социальные сети $1 Фастфуд')
        .replace(/^© 2026 «(.+) Фастфуд». Ҳамаи ҳуқуқҳо ҳифз шудаанд\.$/, '© 2026 «$1 Фастфуд». Все права защищены.')
        .replace(/^([\d.,]+) сомонӣ$/, '$1 сомони');
    return `${leading}${localized}${trailing}`;
}

function translateTextNode(node, force) {
    let source = localizedTextSources.get(node);
    if (source === undefined || (!force && node.data !== localizeText(source))) {
        source = node.data;
        localizedTextSources.set(node, source);
    }
    const localized = localizeText(source);
    if (localized !== node.data) node.data = localized;
}

function translateElement(element, force = false) {
    if (element.nodeType === Node.TEXT_NODE) {
        if (!element.parentElement?.closest('script, style, noscript')) {
            translateTextNode(element, force);
        }
        return;
    }
    if (element.nodeType !== Node.ELEMENT_NODE) return;
    const root = element;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    textNodes.forEach(node => translateTextNode(node, force));
    const elements = [root, ...root.querySelectorAll('*')];
    for (const item of elements) {
        if (item.matches('script, style, noscript')) continue;
        let sources = localizedAttributeSources.get(item);
        if (!sources) {
            sources = new Map();
            localizedAttributeSources.set(item, sources);
        }
        for (const attribute of ['placeholder', 'title', 'alt', 'aria-label', 'aria-roledescription']) {
            if (item.hasAttribute(attribute)) {
                const value = item.getAttribute(attribute);
                let source = sources.get(attribute);
                if (source === undefined || (!force && value !== localizeText(source))) {
                    source = value;
                    sources.set(attribute, source);
                }
                const localized = localizeText(source);
                if (localized !== value) item.setAttribute(attribute, localized);
            }
        }
    }
}

function updateLanguageControl() {
    const toggle = document.querySelector('#language-toggle');
    const current = document.querySelector('#language-current');
    if (!toggle || !current) return;
    current.textContent = currentLanguage === 'tg' ? 'TJ' : 'RU';
    toggle.setAttribute('aria-label', currentLanguage === 'tg' ? 'Интихоби забон' : 'Выбор языка');
    toggle.title = currentLanguage === 'tg' ? 'Интихоби забон' : 'Выбор языка';
    document.querySelectorAll('.language-option').forEach(option => {
        const selected = option.dataset.language === currentLanguage;
        option.setAttribute('aria-checked', String(selected));
        option.classList.toggle('selected', selected);
    });
}

function setLanguage(language) {
    if (!['tg', 'ru'].includes(language) || currentLanguage === language) return;
    currentLanguage = language;
    localStorage.setItem(languageStorageKey, language);
    document.documentElement.lang = language;
    translateElement(document.body, true);
    updateLanguageControl();
    const control = document.querySelector('#language-control');
    control?.classList.remove('language-changing');
    if (control) {
        void control.offsetWidth;
        control.classList.add('language-changing');
        window.setTimeout(() => control.classList.remove('language-changing'), 550);
    }
    updateDocumentTitle();
}

function updateDocumentTitle() {
    const siteName = document.querySelector('#site-name')?.textContent.trim() || 'TAJ BURGER';
    document.title = `${siteName} | ${currentLanguage === 'ru' ? 'Бургеры и фастфуд' : 'Фастфуд'}`;
}

let currentTheme = document.documentElement.dataset.theme === 'day' ? 'day' : 'night';

function updateThemeControl() {
    const button = document.querySelector('#theme-toggle');
    const icon = document.querySelector('#theme-icon');
    const label = button?.querySelector('.theme-toggle-label');
    if (!button || !icon || !label) return;
    const switchingToDay = currentTheme === 'night';
    icon.className = `fa-solid ${switchingToDay ? 'fa-sun' : 'fa-moon'} theme-icon`;
    label.textContent = switchingToDay ? 'Рӯз' : 'Шаб';
    const action = switchingToDay ? 'Ба ҳолати рӯзона гузаштан' : 'Ба ҳолати шабона гузаштан';
    button.setAttribute('aria-label', action);
    button.title = action;
}

function setTheme(theme) {
    if (!['day', 'night'].includes(theme) || currentTheme === theme) return;
    currentTheme = theme;
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('lazzatTheme', theme);
    updateThemeControl();
    const body = document.body;
    body.classList.remove('theme-changing');
    void body.offsetWidth;
    body.classList.add('theme-changing');
    window.setTimeout(() => body.classList.remove('theme-changing'), 550);
}

function initializeLanguageSelector() {
    document.documentElement.lang = currentLanguage;
    document.documentElement.dataset.theme = currentTheme;
    updateLanguageControl();
    updateThemeControl();
    translateElement(document.body, true);
    updateDocumentTitle();
    document.querySelector('#theme-toggle')?.addEventListener('click', () => {
        setTheme(currentTheme === 'night' ? 'day' : 'night');
    });
    const toggle = document.querySelector('#language-toggle');
    const menu = document.querySelector('#language-menu');
    toggle?.addEventListener('click', () => {
        const opened = menu?.classList.toggle('is-open') || false;
        toggle.setAttribute('aria-expanded', String(opened));
    });
    document.querySelectorAll('.language-option').forEach(option => {
        option.addEventListener('click', () => {
            setLanguage(option.dataset.language);
            menu?.classList.remove('is-open');
            toggle?.setAttribute('aria-expanded', 'false');
        });
    });
    document.addEventListener('click', event => {
        const control = document.querySelector('#language-control');
        if (control && !control.contains(event.target)) {
            menu?.classList.remove('is-open');
            toggle?.setAttribute('aria-expanded', 'false');
        }
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            menu?.classList.remove('is-open');
            toggle?.setAttribute('aria-expanded', 'false');
        }
    });
    const observer = new MutationObserver(mutations => {
        for (const mutation of mutations) {
            if (mutation.type === 'childList') {
                mutation.addedNodes.forEach(translateElement);
            } else if (mutation.type === 'characterData') {
                translateElement(mutation.target);
            } else if (mutation.type === 'attributes') {
                translateElement(mutation.target);
            }
        }
    });
    observer.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['placeholder', 'title', 'alt', 'aria-label', 'aria-roledescription']
    });
}

const API_URL = `${API_BASE}/orders`;
const CUSTOMERS_API_URL = `${API_BASE}/customers`;
const REVIEWS_API_URL = `${API_BASE}/reviews`;
const PRODUCTS_API_URL = `${API_BASE}/products`;
const SETTINGS_API_URL = `${API_BASE}/settings`;
const ADVERTISEMENTS_API_URL = `${API_BASE}/advertisements`;
const paymentState = {
    cash: {
        active: true,
        title: 'Нақдӣ ба курьер ҳангоми расонидан',
        note: 'Пули фармоишро ҳангоми гирифтани он ба курьер супоред.'
    },
    alif: {},
    eskhata: {},
    dushanbe: {}
};
let products = [];
const categories = [['all', 'Ҳама'], ['burgers', 'Бургерҳо'], ['pizza', 'Питтса'], ['snacks', 'Снакҳо'], ['drinks', 'Нӯшокиҳо'], ['combo', 'Комбо']];
const state = { category: 'all', search: '', cart: [], sale: { active: false, percent: 0, title: 'Аксияи махсус', description: 'Фармоишҳои ин ҳафта бо арзиши махсус', badge: 'Аксия' } };
let customerMode = 'register';
let currentCustomer = null;
let customerOrdersTimer = null;
let customerOrdersCache = [];
let selectedReviewOrderId = null;
let previousCustomerOrderStates = new Map();
const $ = selector => document.querySelector(selector);
const trackingSteps = ['Қабул шуд', 'Дар тайёркунӣ', 'Дар роҳ', 'Расонида шуд'];
let selectedRating = 0;
let trackingTimer;
let advertisements = [];
let advertisementIndex = 0;
let advertisementRotationTimer = null;
let advertisementRefreshTimer = null;
let advertisementExpiryTimer = null;
let advertisementPaused = false;

document.addEventListener('DOMContentLoaded', async () => {
    initializeLanguageSelector();
    await loadProducts();
    await loadSiteSettings();
    await loadPublicAdvertisements();
    await loadPublicReviews();
    await initializeCustomerSession();
    renderCategories();
    renderProducts();
    bindEvents();
    initializeVisualMotion();
    startAdvertisementRotation();
    renderCart();
});

function initializeVisualMotion() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const motionTargets = [
        '.hero-shell > .max-w-7xl > .grid > *',
        '#menu h2',
        '.product-card',
        '.feature-card',
        '.stat-box',
        '.review-card',
        '#public-reviews-container > *',
        '.cta-panel',
        '.advertisement-shell'
    ].join(',');

    if (!('IntersectionObserver' in window)) {
        document.querySelectorAll(motionTargets).forEach(element => element.classList.add('motion-visible'));
        return;
    }

    const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('motion-visible');
            observer.unobserve(entry.target);
        });
    }, { threshold: 0.12, rootMargin: '0px 0px -36px 0px' });

    const observeMotionTargets = root => {
        const targets = [];
        if (root instanceof Element && root.matches(motionTargets)) targets.push(root);
        if (root.querySelectorAll) targets.push(...root.querySelectorAll(motionTargets));
        targets.forEach((element, index) => {
            if (element.classList.contains('motion-ready')) return;
            element.classList.add('motion-ready');
            element.style.setProperty('--motion-delay', `${Math.min(index, 5) * 70}ms`);
            observer.observe(element);
        });
    };

    observeMotionTargets(document);
    new MutationObserver(mutations => {
        mutations.forEach(mutation => mutation.addedNodes.forEach(node => {
            if (node instanceof Element) observeMotionTargets(node);
        }));
    }).observe(document.body, { childList: true, subtree: true });
}

async function initializeCustomerSession() {
    localStorage.removeItem('lazzatCustomerId');
    localStorage.removeItem('lazzatCustomerPassword');
    localStorage.removeItem('lazzatCustomerName');
    localStorage.removeItem('lazzatCustomerPhone');
    localStorage.removeItem('lazzatCustomerAddress');
    localStorage.removeItem('lazzatOrderId');
    try {
        const response = await fetch(`${CUSTOMERS_API_URL}/me`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (!response.ok) {
            currentCustomer = null;
            $('#checkout-form').reset();
            updateCustomerButton(false);
            return null;
        }
        const result = await response.json();
        saveCustomerProfile(result.customer);
        updateCustomerButton(true);
        return result.customer;
    } catch {
        currentCustomer = null;
        $('#checkout-form').reset();
        updateCustomerButton(false);
        return null;
    }
}

function saveCustomerProfile(customer) {
    if (!customer) return;
    if (currentCustomer && currentCustomer.phone !== customer.phone) {
        localStorage.removeItem('lazzatOrderId');
    }
    currentCustomer = customer;
    localStorage.removeItem('lazzatCustomerId');
    localStorage.removeItem('lazzatCustomerPassword');
    localStorage.removeItem('lazzatCustomerName');
    localStorage.removeItem('lazzatCustomerPhone');
    localStorage.removeItem('lazzatCustomerAddress');
    const checkoutName = document.querySelector('#checkout-form input[name="name"]');
    const checkoutPhone = document.querySelector('#checkout-form input[name="phone"]');
    const checkoutAddress = document.querySelector('#checkout-form input[name="address"]');
    if (checkoutName) checkoutName.value = customer.name || '';
    if (checkoutPhone) checkoutPhone.value = customer.phone || '';
    if (checkoutAddress) checkoutAddress.value = customer.address || '';
}

async function loadPublicReviews() {
    const container = document.querySelector('#public-reviews-container');
    if (!container) return;
    try {
        const response = await fetch(REVIEWS_API_URL, { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (!response.ok) return;
        const reviews = await response.json();
        if (!Array.isArray(reviews) || !reviews.length) {
            container.innerHTML = '<p class="col-span-full rounded-2xl border border-slate-800 p-5 text-center text-sm text-slate-400">Ҳоло ягон отзыв сабт нашудааст. Баъди гирифтани фармоиш метавонед фикри худро гузоред.</p>';
            return;
        }
        container.innerHTML = reviews.slice(0, 6).map(review => `
            <article class="review-card">
                <div class="review-stars">${'★'.repeat(Number(review.rating || 0))}${'☆'.repeat(5 - Number(review.rating || 0))}</div>
                <p>«${escapeClientText(review.comment || 'Отзыв гузошта нашудааст')}»</p>
                <div class="review-user"><strong>${escapeClientText(review.customer?.name || 'Клиент')}</strong><span>${escapeClientText(review.createdAt ? new Date(review.createdAt).toLocaleDateString(currentLanguage === 'ru' ? 'ru-RU' : 'tg-TJ') : 'Клиенти мо')}</span></div>
            </article>
        `).join('');
    } catch (error) {
        console.warn('Отзывҳо бор нашуданд:', error.message);
    }
}

function escapeClientText(value) {
    return String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' })[character]);
}

function safeExternalUrl(value) {
    try {
        const raw = String(value || '').trim();
        if (!raw) return '';
        const url = new URL(raw, window.location.href);
        return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch {
        return '';
    }
}

function safeProductImageUrl(value) {
    const raw = String(value || '').trim();
    const dataImage = raw.match(/^data:image\/(?:jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/i);
    if (dataImage && dataImage[1].length <= Math.ceil((8 * 1024 * 1024 * 4) / 3)) {
        return raw;
    }
    return safeExternalUrl(raw);
}

function updateCustomerButton(isRegistered) {
    const button = document.querySelector('#customer-register');
    const label = document.querySelector('#customer-register-label');
    if (!button || !label) return;
    label.textContent = isRegistered ? 'Фармоишҳои ман' : 'Ворид шудан';
    button.setAttribute('aria-label', isRegistered ? 'Фармоишҳои ман' : 'Ворид шудан ё сабти ном');
    button.setAttribute('title', isRegistered ? 'Фармоишҳои ман' : 'Ворид шудан ё сабти ном');
}

function setCustomerMode(mode) {
    customerMode = mode;
    const title = document.querySelector('#customer-modal-title');
    const submit = document.querySelector('#customer-form button[type="submit"]');
    const name = document.querySelector('#customer-form input[name="name"]');
    const address = document.querySelector('#customer-form input[name="address"]');
    const modeToggle = document.querySelector('#customer-mode-toggle');
    const forgotPassword = document.querySelector('#customer-forgot-password');
    const resetPanel = document.querySelector('#customer-password-reset');
    const authMessage = document.querySelector('#customer-auth-message');
    if (title) title.textContent = mode === 'login' ? 'Ворид шудан' : 'Бақайдгирии муштарӣ';
    if (submit) submit.textContent = mode === 'login' ? 'Ворид шудан' : 'Регистрация кардан';
    if (name) {
        name.classList.toggle('hidden', mode === 'login');
        name.required = mode !== 'login';
    }
    if (address) {
        address.classList.toggle('hidden', mode === 'login');
        address.required = false;
    }
    if (modeToggle) modeToggle.textContent = mode === 'login'
        ? 'Ҳисоби нав эҷод кунед'
        : 'Аллакай ҳисоб доред? Ворид шавед';
    forgotPassword?.classList.toggle('hidden', mode !== 'login');
    resetPanel?.classList.add('hidden');
    modeToggle?.classList.remove('hidden');
    if (authMessage) authMessage.textContent = '';
}

async function registerCustomer(profile) {
    const response = await fetch(CUSTOMERS_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(profile)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Реєстрация иҷро нашуд');

    saveCustomerProfile(result.customer);
    updateCustomerButton(true);
    return result.customer;
}

function getDiscountedPrice(price) {
    if (!state.sale.active) return Number(price);
    const percent = Number(state.sale.percent || 0);
    return Math.max(0, Math.round((Number(price) * (100 - percent)) / 100));
}

function renderPromoBanner() {
    const banner = document.getElementById('promo-banner');
    if (!banner) return;
    if (!state.sale.active) {
        banner.classList.add('hidden');
        return;
    }
    banner.classList.remove('hidden');
    banner.innerHTML = `<i class="fa-solid fa-tag"></i> ${escapeClientText(state.sale.title || 'Аксияи махсус')} • ${escapeClientText(state.sale.badge || 'Аксия')} ${Number(state.sale.percent) || 0}%`;
}

function renderAdvertisement() {
    const section = $('#advertisement-ribbon');
    const content = $('#advertisement-content');
    if (!section || !content) return;
    advertisements = advertisements.filter(ad => new Date(ad.expiresAt).getTime() > Date.now());
    if (advertisements.length) advertisementIndex %= advertisements.length;
    const ad = advertisements[advertisementIndex];
    if (!ad) {
        section.classList.add('hidden');
        content.replaceChildren();
        $('#advertisement-dots').replaceChildren();
        return;
    }

    section.classList.remove('hidden');

    const banner = document.createElement('div');
    banner.className = 'advertisement-banner';

    const mediaWrap = document.createElement('div');
    mediaWrap.className = 'advertisement-thumb-wrap';
    const media = ad.mediaType.startsWith('image/')
        ? document.createElement('img')
        : document.createElement('video');
    media.src = safeExternalUrl(new URL(ad.mediaUrl, window.location.href).href);
    media.className = 'advertisement-thumb-media';
    media.alt = ad.title;
    if (media instanceof HTMLVideoElement) {
        media.muted = true;
        media.loop = true;
        media.autoplay = true;
        media.playsInline = true;
    }
    mediaWrap.append(media);

    const infoWrap = document.createElement('div');
    infoWrap.className = 'advertisement-banner-info';

    const topTag = document.createElement('div');
    topTag.className = 'advertisement-banner-tag';
    topTag.innerHTML = `<i class="fa-solid fa-handshake"></i> БЕҲТАРИН ПАРТНЁРИ МО / OUR BEST PARTNER`;

    const descEl = document.createElement('div');
    descEl.className = 'advertisement-banner-desc';
    descEl.innerHTML = `<span>ТАВСИЯ МЕКУНЕМ / RECOMMENDED:</span> ${escapeClientText(ad.title)}${ad.description ? ' — ' + escapeClientText(ad.description) : ''}`;

    infoWrap.append(topTag, descEl);

    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'advertisement-banner-actions';

    if (ad.linkUrl) {
        const safeLink = safeExternalUrl(ad.linkUrl);
        const link = document.createElement('a');
        link.href = safeLink;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'advertisement-action-btn';
        link.textContent = ad.buttonText || 'БОЗДИД НАМУДАН';
        actionsWrap.append(link);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'advertisement-close-btn';
    closeBtn.setAttribute('aria-label', 'Пӯшидан');
    closeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    closeBtn.addEventListener('click', () => {
        section.classList.add('hidden');
    });
    actionsWrap.append(closeBtn);

    banner.append(mediaWrap, infoWrap, actionsWrap);
    content.replaceChildren(banner);

    const dots = $('#advertisement-dots');
    dots.replaceChildren(...advertisements.map((item, index) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = index === advertisementIndex ? 'advertisement-dot active' : 'advertisement-dot';
        dot.setAttribute('aria-label', `Намоиши рекламаи ${index + 1}: ${item.title}`);
        dot.setAttribute('aria-current', index === advertisementIndex ? 'true' : 'false');
        dot.addEventListener('click', () => {
            advertisementIndex = index;
            renderAdvertisement();
        });
        return dot;
    }));
}

async function loadPublicAdvertisements() {
    try {
        const response = await fetch(ADVERTISEMENTS_API_URL, { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        advertisements = Array.isArray(result.advertisements) ? result.advertisements : [];
        advertisementIndex = advertisements.length ? advertisementIndex % advertisements.length : 0;
        renderAdvertisement();
        clearTimeout(advertisementExpiryTimer);
        const nextExpiry = advertisements
            .map(ad => new Date(ad.expiresAt).getTime())
            .filter(expiry => Number.isFinite(expiry) && expiry > Date.now())
            .sort((first, second) => first - second)[0];
        if (nextExpiry) {
            advertisementExpiryTimer = setTimeout(loadPublicAdvertisements, Math.max(0, nextExpiry - Date.now() + 250));
        }
    } catch (error) {
        advertisements = advertisements.filter(ad => new Date(ad.expiresAt).getTime() > Date.now());
        renderAdvertisement();
        console.warn('Рекламаҳо бор нашуданд:', error.message);
    }
}

function startAdvertisementRotation() {
    const section = $('#advertisement-ribbon');
    section?.addEventListener('pointerenter', () => { advertisementPaused = true; });
    section?.addEventListener('pointerleave', () => { advertisementPaused = false; });
    section?.addEventListener('focusin', () => { advertisementPaused = true; });
    section?.addEventListener('focusout', event => {
        if (!section.contains(event.relatedTarget)) advertisementPaused = false;
    });
    advertisementRotationTimer = setInterval(() => {
        if (advertisementPaused || document.hidden || advertisements.length < 2) return;
        advertisementIndex = (advertisementIndex + 1) % advertisements.length;
        renderAdvertisement();
    }, 3000);
    advertisementRefreshTimer = setInterval(loadPublicAdvertisements, 30_000);
}

function renderPaymentMethods() {
    const select = $('#payment-method');
    if (!select) return;
    const activePayments = Object.entries(paymentState).filter(([, payment]) => payment.active !== false);
    select.innerHTML = '<option value="">Интихоб кунед</option>' + activePayments.map(([key, payment]) => `<option value="${escapeClientText(key)}">${escapeClientText(payment.title)}</option>`).join('');
    if (!activePayments.length) select.innerHTML = '<option value="">Усули пардохт дастрас нест</option>';
}

function showPaymentDetails(key) {
    const payment = paymentState[key];
    const details = $('#payment-details');
    const walletLink = $('#payment-wallet-link');
    if (!details || !payment) return;
    details.classList.remove('hidden');
    const note = $('#checkout-payment-note');
    if (note) {
        note.textContent = key === 'cash'
            ? 'Пардохт ба курьер ҳангоми гирифтани фармоиш.'
            : 'Баъд аз гузаронидани пул чекро ба WhatsApp фиристед. Заказ баъд аз тасдиқи админ қабул мешавад.';
    }
    if (key === 'cash') {
        details.innerHTML = `<p class="font-black text-emerald-300 mb-2">${escapeClientText(payment.title)}</p><p>${escapeClientText(payment.note)}</p>`;
        if (walletLink) walletLink.classList.add('hidden');
        return;
    }
    details.innerHTML = `<p class="font-black text-amber-300 mb-2">${escapeClientText(payment.title)}</p>${payment.number ? `<p>Рақами ҳамён: <strong class="text-white select-all">${escapeClientText(payment.number)}</strong></p>` : ''}${payment.card ? `<p>Рақами карта: <strong class="text-white select-all">${escapeClientText(payment.card)}</strong></p>` : ''}${payment.note ? `<p class="mt-2 text-slate-400">${escapeClientText(payment.note)}</p>` : ''}${!payment.number && !payment.card ? '<p class="text-red-300">Реквизити ин усул ҳоло дар админ ворид нашудааст.</p>' : ''}`;
    const safeLink = safeExternalUrl(payment.link);
    if (walletLink) {
        walletLink.href = safeLink || '#';
        walletLink.classList.toggle('hidden', !safeLink);
    }
}

function openSelectedWallet(key) {
    const link = safeExternalUrl(paymentState[key]?.link);
    if (link) window.open(link, '_blank', 'noopener,noreferrer');
}

function applySiteBrand(siteName) {
    const name = String(siteName || '').trim();
    if (!name) return;

    const siteNameElement = $('#site-name');
    const storyLabel = document.querySelector('#story .text-center > span');
    const footerLinks = document.querySelector('footer .social-links');
    const footerCopyright = document.querySelector('footer .border-t');
    const restaurantLabel = document.querySelector('.label-restaurant');

    if (siteNameElement) siteNameElement.textContent = name;
    if (storyLabel) storyLabel.textContent = `Чаро ${name}?`;
    if (footerLinks) footerLinks.setAttribute('aria-label', `Шабакаҳои иҷтимоии ${name} Фастфуд`);
    if (footerCopyright) footerCopyright.textContent = `© 2026 «${name} Фастфуд». Ҳамаи ҳуқуқҳо ҳифз шудаанд.`;
    if (restaurantLabel) restaurantLabel.textContent = name;
    updateDocumentTitle();
}

async function loadSiteSettings() {
    try {
        const response = await fetch(SETTINGS_API_URL, { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (!response.ok) return;
        const result = await response.json();
        const site = result.site || {};
        if (site.siteName) {
            applySiteBrand(site.siteName);
        }
        if (site.logoUrl && /^https?:\/\//i.test(site.logoUrl)) {
            const logoMark = $('#site-logo-mark');
            const logoImage = document.createElement('img');
            logoImage.src = site.logoUrl;
            logoImage.alt = site.siteName || 'Logo';
            logoImage.className = 'w-full h-full object-cover rounded-2xl';
            logoMark.replaceChildren(logoImage);
        }
        const social = result.social || {};
        const links = {
            instagram: ['#instagram-link'],
            whatsapp: ['#whatsapp-link', '#contact-whatsapp-link'],
            telegram: ['#telegram-link', '#contact-telegram-link']
        };
        Object.entries(links).forEach(([name, selectors]) => {
            const href = safeExternalUrl(social[name]);
            selectors.forEach(selector => {
                const link = $(selector);
                if (!link) return;
                if (href) {
                    link.setAttribute('href', href);
                    link.classList.remove('hidden');
                } else {
                    link.setAttribute('href', '#');
                    link.classList.add('hidden');
                }
            });
        });
        if (result.sale) {
            state.sale = { ...state.sale, ...result.sale };
        }
        Object.assign(paymentState, result.payments || {});
        renderPaymentMethods();
        renderPromoBanner();
    } catch (error) {
        console.warn('Танзимоти сайт бор нашуданд:', error.message);
    }
}

async function loadProducts() {
    try {
        const response = await fetch(PRODUCTS_API_URL, { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const remoteProducts = await response.json();
        if (!Array.isArray(remoteProducts)) throw new Error('Рӯйхати маҳсулот нодуруст аст.');
        const productsChanged = JSON.stringify(products) !== JSON.stringify(remoteProducts);
        products = remoteProducts;
        if (productsChanged) renderProducts();
    } catch (error) {
        console.warn('Маҳсулотҳои серверӣ бор нашуданд:', error.message);
    }
}
function bindEvents() {
    setInterval(() => {
        if (!document.hidden) loadProducts();
    }, 30_000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) loadProducts();
    });
    $('#search-input').addEventListener('input', event => {
        state.search = event.target.value.trim().toLocaleLowerCase('tg-TJ');
        if (state.search) state.category = 'all';
        renderCategories();
        renderProducts();
    });
    $('#cart-open').addEventListener('click', () => setOverlay('#cart-drawer', true)); $('#cart-close').addEventListener('click', () => setOverlay('#cart-drawer', false));
    $('#checkout-open').addEventListener('click', openCheckout); $('#checkout-close').addEventListener('click', () => setOverlay('#checkout-modal', false)); $('#checkout-form').addEventListener('submit', submitOrder);
    $('#payment-method').addEventListener('change', event => { showPaymentDetails(event.target.value); openSelectedWallet(event.target.value); });
    $('#customer-register').addEventListener('click', () => {
        setOverlay('#cart-drawer', false);
        if (currentCustomer) {
            openCustomerOrders();
            return;
        }
        setCustomerMode('register');
        setOverlay('#customer-modal', true);
    });
    $('#customer-close').addEventListener('click', () => setOverlay('#customer-modal', false));
    $('#customer-mode-toggle').addEventListener('click', () => {
        setCustomerMode(customerMode === 'login' ? 'register' : 'login');
    });
    $('#customer-forgot-password').addEventListener('click', () => {
        const panel = $('#customer-password-reset');
        const phone = $('#customer-form input[name="phone"]').value.trim();
        $('#customer-reset-request-form input[name="phone"]').value = phone;
        $('#customer-reset-message').textContent = '';
        $('#customer-reset-confirm-form').classList.add('hidden');
        $('#customer-reset-request-form').classList.remove('hidden');
        $('#customer-form').classList.add('hidden');
        $('#customer-mode-toggle').classList.add('hidden');
        $('#customer-forgot-password').classList.add('hidden');
        $('#customer-auth-message').textContent = '';
        panel.classList.remove('hidden');
        $('#customer-reset-request-form input[name="phone"]').focus();
    });
    $('#customer-reset-cancel').addEventListener('click', () => {
        $('#customer-password-reset').classList.add('hidden');
        $('#customer-form').classList.remove('hidden');
        $('#customer-mode-toggle').classList.remove('hidden');
        $('#customer-forgot-password').classList.toggle('hidden', customerMode !== 'login');
        $('#customer-reset-message').textContent = '';
    });
    $('#customer-reset-request-form').addEventListener('submit', async event => {
        event.preventDefault();
        const phone = new FormData(event.target).get('phone')?.toString().trim() || '';
        const message = $('#customer-reset-message');
        const submit = event.target.querySelector('button[type="submit"]');
        submit.disabled = true;
        try {
            const response = await fetch(`${CUSTOMERS_API_URL}/password-reset/request`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ phone })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Дархости рамз иҷро нашуд.');
            message.textContent = result.debugCode
                ? `Дар реҷаи маҳаллӣ рамзи санҷишӣ: ${result.debugCode}. ${result.message}`
                : result.message || 'Агар барои ин рақам ҳисоб бошад, рамзи барқароркунӣ дастрас мешавад.';
            if (result.debugCode) {
                $('#customer-reset-confirm-form').classList.remove('hidden');
                $('#customer-reset-confirm-form input[name="code"]').focus();
            }
        } catch (error) {
            message.textContent = error.message || 'Дархости рамз иҷро нашуд.';
        } finally {
            submit.disabled = false;
        }
    });
    $('#customer-reset-confirm-form').addEventListener('submit', async event => {
        event.preventDefault();
        const formData = new FormData(event.target);
        const phone = $('#customer-reset-request-form input[name="phone"]').value.trim();
        const message = $('#customer-reset-message');
        const submit = event.target.querySelector('button[type="submit"]');
        submit.disabled = true;
        try {
            const response = await fetch(`${CUSTOMERS_API_URL}/password-reset/confirm`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                    phone,
                    code: formData.get('code'),
                    password: formData.get('password')
                })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || 'Парол иваз карда нашуд. Баъдтар кӯшиш кунед.');
            $('#customer-password-reset').classList.add('hidden');
            $('#customer-form').classList.remove('hidden');
            $('#customer-mode-toggle').classList.remove('hidden');
            $('#customer-forgot-password').classList.remove('hidden');
            $('#customer-form input[name="phone"]').value = phone;
            $('#customer-form input[name="password"]').value = '';
            event.target.reset();
            message.textContent = '';
            $('#customer-auth-message').textContent = result.message || 'Парол нав карда шуд. Акнун бо пароли нав ворид шавед.';
        } catch (error) {
            message.textContent = error.message || 'Парол иваз карда нашуд. Баъдтар кӯшиш кунед.';
        } finally {
            submit.disabled = false;
        }
    });
    $('#customer-orders-close').addEventListener('click', closeCustomerOrders);
    $('#customer-logout').addEventListener('click', logoutCustomer);
    $('#customer-form').addEventListener('submit', async event => {
        event.preventDefault();
        const formData = new FormData(event.target);
        if (customerMode === 'login') {
            try {
                const response = await fetch(`${CUSTOMERS_API_URL}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ phone: formData.get('phone'), password: formData.get('password') }) });
                const result = await response.json();
                if (!response.ok) throw new Error(result.message || 'Ворид шудан иҷро нашуд');
                currentCustomer = result.customer;
                saveCustomerProfile(currentCustomer);
                updateCustomerButton(true);
                setOverlay('#customer-modal', false);
                showToast('Шумо бомуваффақият ворид шудед');
                event.target.reset();
            } catch (error) {
                $('#customer-auth-message').textContent = error.message || 'Ворид шудан иҷро нашуд';
            }
            return;
        }
        const profile = {
            name: formData.get('name')?.toString().trim(),
            phone: formData.get('phone')?.toString().trim(),
            address: formData.get('address')?.toString().trim() || '',
            password: formData.get('password')?.toString().trim() || ''
        };
        if (!profile.name || !profile.phone || !profile.password) {
            showToast('Ном, телефон ва парол бояд пур карда шаванд');
            return;
        }
        try {
            const customer = await registerCustomer(profile);
            const checkoutName = document.querySelector('#checkout-form input[name="name"]');
            const checkoutPhone = document.querySelector('#checkout-form input[name="phone"]');
            const checkoutAddress = document.querySelector('#checkout-form input[name="address"]');
            if (checkoutName) checkoutName.value = customer.name;
            if (checkoutPhone) checkoutPhone.value = customer.phone;
            if (checkoutAddress) checkoutAddress.value = customer.address || '';
            setOverlay('#customer-modal', false);
            event.target.reset();
            showToast('Регистрация карда шуд. Хуш омадед!');
            window.location.hash = 'top';
        } catch (error) {
            showToast(error.message || 'Реєстрация иҷро нашуд');
        }
    });
    $('#track-order-open').addEventListener('click', openTracking);
    $('#tracking-close').addEventListener('click', closeTracking);
    $('#received-button').addEventListener('click', markOrderReceived);
    $('#review-form').addEventListener('submit', submitReview);
    $('#rating-buttons').addEventListener('click', event => {
        const button = event.target.closest('[data-rating]');
        if (!button) return;
        selectedRating = Number(button.dataset.rating);
        document.querySelectorAll('#rating-buttons [data-rating]').forEach(item => {
            const selected = Number(item.dataset.rating) <= selectedRating;
            item.classList.toggle('selected', selected);
            item.setAttribute('aria-checked', String(Number(item.dataset.rating) === selectedRating));
        });
    });
    document.querySelectorAll('[data-add]').forEach(button => { button.onclick = () => addToCart(button.dataset.add, button); });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            setOverlay('#cart-drawer', false);
            setOverlay('#checkout-modal', false);
            setOverlay('#customer-modal', false);
            closeCustomerOrders();
            closeTracking();
        }
    });
    updateTrackingButton();
}
function renderCategories() { $('#category-tabs').innerHTML = categories.map(([id, label]) => `<button class="${id === state.category ? 'active' : ''}" data-category="${id}" role="tab">${label}</button>`).join(''); $('#category-tabs').onclick = event => { const button = event.target.closest('button'); if (!button) return; state.category = button.dataset.category; renderCategories(); renderProducts(); }; }
function renderProducts() {
    const visible = products.filter(product => {
        const matchesCategory = state.category === 'all' || product.category === state.category;
        const searchableValues = [product.name, product.description, product.category, product.tag];
        const searchableText = [...searchableValues, ...searchableValues.map(value => localizeText(String(value || '')))]
            .map(value => String(value || '').toLocaleLowerCase('tg-TJ'))
            .join(' ');
        return matchesCategory && searchableText.includes(state.search);
    });
    $('#products-grid').innerHTML = visible.length ? visible.map(product => {
        const discountedPrice = getDiscountedPrice(product.price);
        const hasDiscount = state.sale.active && discountedPrice !== Number(product.price);
        const imageUrl = safeProductImageUrl(product.image);
        const imageLoading = imageUrl.startsWith('data:image/') ? 'eager' : 'lazy';
        return `<article class="product-card"><div class="product-image"><img src="${escapeClientText(imageUrl)}" alt="${escapeClientText(product.name)}" loading="${imageLoading}">${product.tag ? `<span class="product-tag">${escapeClientText(product.tag)}</span>` : ''}${hasDiscount ? `<span class="product-sale">-${Number(state.sale.percent) || 0}%</span>` : ''}</div><div class="product-info"><h3>${escapeClientText(product.name)}</h3><p>${escapeClientText(product.description)}</p><div class="product-row"><span class="price-wrap"><span class="price">${discountedPrice} сомонӣ</span>${hasDiscount ? `<span class="old-price">${Number(product.price)} сомонӣ</span>` : ''}</span><button class="add-button" data-add="${escapeClientText(product.id)}" aria-label="Илова кардани ${escapeClientText(product.name)}">+</button></div></div></article>`;
    }).join('') : '<p class="empty-cart">Маҳсулот ёфт нашуд.</p>';
    $('#products-grid').querySelectorAll('[data-add]').forEach(button => button.onclick = () => addToCart(button.dataset.add, button));
}
function addToCart(productId, button) { const product = products.find(item => item.id === productId); if (!product) return; const finalPrice = getDiscountedPrice(product.price); state.cart.push({ ...product, price: finalPrice, cartId: `${product.id}-${Date.now()}` }); if (button) { button.classList.remove('is-added'); void button.offsetWidth; button.classList.add('is-added'); setTimeout(() => button.classList.remove('is-added'), 500); } renderCart(); showToast(`${product.name} ба сабад илова шуд`); }
function cartTotal() { return state.cart.reduce((sum, item) => sum + Number(item.price || 0), 0); }
function renderCart() {
    $('#cart-count').textContent = state.cart.length; $('#cart-total').textContent = `${cartTotal()} сомонӣ`; $('#checkout-open').disabled = state.cart.length === 0; updateTrackingButton();
    $('#cart-items').innerHTML = state.cart.length ? state.cart.map(item => `<div class="cart-item"><img src="${escapeClientText(safeProductImageUrl(item.image))}" alt="${escapeClientText(item.name)}"><div class="cart-item-info"><strong>${escapeClientText(item.name)}</strong><small>${Number(item.price)} сомонӣ</small></div><button class="remove-item" data-remove="${escapeClientText(item.cartId)}" aria-label="Нест кардан">×</button></div>`).join('') : '<p class="empty-cart">Сабад ҳоло холӣ аст.<br>Аз меню чизе интихоб кунед.</p>';
    $('#cart-items').querySelectorAll('[data-remove]').forEach(button => button.onclick = () => { state.cart = state.cart.filter(item => item.cartId !== button.dataset.remove); renderCart(); });
}
function updateTrackingButton() {
    $('#track-order-open').classList.toggle('hidden', !currentCustomer || !localStorage.getItem('lazzatOrderId'));
}
function openCheckout() {
    if (!state.cart.length) return showToast('Аввал ба сабад маҳсулот илова кунед');
    if (!currentCustomer) {
        setOverlay('#cart-drawer', false);
        setCustomerMode('register');
        setOverlay('#customer-modal', true);
        showToast('Барои фармоиш аввал ба ҳисоби худ ворид шавед.');
        return;
    }
    renderPaymentMethods();
    setOverlay('#cart-drawer', false);
    setOverlay('#checkout-modal', true);
}
function setOverlay(selector, isOpen) { const element = $(selector); element.classList.toggle('hidden', !isOpen); element.setAttribute('aria-hidden', String(!isOpen)); }
async function submitOrder(event) {
    event.preventDefault();
    const form = new FormData(event.target);
    const name = String(form.get('name') || '').trim();
    const phone = String(form.get('phone') || '').trim();
    const address = String(form.get('address') || '').trim();
    const paymentMethod = String(form.get('paymentMethod') || '').trim();
    if (!name || !phone || !address) {
        $('#checkout-error').textContent = 'Ном, телефон ва суроға бояд пур карда шаванд.';
        return;
    }
    if (!currentCustomer) {
        $('#checkout-error').textContent = 'Барои идома ба ҳисоби худ ворид шавед.';
        return;
    }
    if (!paymentMethod || !paymentState[paymentMethod]) {
        $('#checkout-error').textContent = 'Усули пардохтро интихоб кунед.';
        return;
    }
    const quantities = new Map();
    for (const item of state.cart) quantities.set(item.id, (quantities.get(item.id) || 0) + 1);
    const orderData = {
        items: [...quantities].map(([id, quantity]) => ({ id, quantity })),
        customer: { address },
        paymentMethod
    };
    const submitButton = event.target.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    submitButton.style.opacity = '.6';
    $('#checkout-error').textContent = '';
    try {
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(orderData)
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Фармоиш қабул нашуд');

        const order = result.order;
        const orderLabel = `#${order.orderNumber}`;
        localStorage.setItem('lazzatOrderId', order.id);
        saveCustomerProfile(currentCustomer);
        state.cart = [];
        renderCart();
        event.target.reset();
        setOverlay('#checkout-modal', false);

        if (paymentMethod !== 'cash') {
            const whatsapp = document.querySelector('#whatsapp-link')?.href || '';
            const receiptText = currentLanguage === 'ru'
                ? `Здравствуйте, отправляю чек по заказу ${orderLabel}\nИмя: ${name}\nСумма: ${order.totalPrice} сомони\nСпособ оплаты: ${paymentState[paymentMethod].title}`
                : `Салом, чек барои фармоиши ${orderLabel}\nНом: ${name}\nМаблағ: ${order.totalPrice} сомонӣ\nУсул: ${paymentState[paymentMethod].title}`;
            const receiptMessage = encodeURIComponent(receiptText);
            if (whatsapp) window.open(`${whatsapp}${whatsapp.includes('?') ? '&' : '?'}text=${receiptMessage}`, '_blank');
        }
        const confirmationMessage = paymentMethod === 'cash'
            ? `Фармоиши ${orderLabel} сабт шуд: ${order.totalPrice} сомонӣ. Пардохт ба курьер ҳангоми гирифтани фармоиш.`
            : `Фармоиши ${orderLabel} сабт шуд: ${order.totalPrice} сомонӣ`;
        showToast(confirmationMessage);
    } catch (error) {
        $('#checkout-error').textContent = error.message.includes('fetch')
            ? 'Сервер дастрас нест. Пайвастшавиро санҷида, аз нав кӯшиш кунед.'
            : error.message;
    } finally {
        submitButton.disabled = false;
        submitButton.style.opacity = '1';
    }
}

function normalizeCustomerPaymentStatus(value) {
    const status = String(value || '').trim().toUpperCase();
    if (['PAID', 'CONFIRMED', 'ПАРДОХТ ШУД'].includes(status)) return 'PAID';
    if (status === 'FAILED') return 'FAILED';
    if (status === 'EXPIRED') return 'EXPIRED';
    if (['CANCELLED', 'CANCELED'].includes(status)) return 'CANCELLED';
    return 'PENDING';
}

function customerOrderGroup(order) {
    if (order.status === 'Бекор шуд') return 'cancelled';
    if (order.status === 'Расонида шуд') return 'completed';
    return 'active';
}

function renderCustomerOrderCard(order) {
    const paymentStatus = normalizeCustomerPaymentStatus(order.paymentStatus);
    const paymentLabels = {
        PENDING: 'Интизори пардохт',
        PAID: 'Пардохт шуд',
        FAILED: 'Пардохт ноком шуд',
        EXPIRED: 'Ҳисобнома гузаштааст',
        CANCELLED: 'Пардохт бекор шуд'
    };
    const items = Array.isArray(order.items) ? order.items : [];
    const receiptItems = items.map(item => {
        const quantity = Math.max(1, Number(item.quantity) || 1);
        const price = Math.max(0, Number(item.price) || 0);
        return `<li class="flex justify-between gap-3 text-xs text-slate-300"><span>${escapeClientText(item.name || 'Маҳсулот')} × ${quantity}</span><span>${(price * quantity).toFixed(2)} сомонӣ</span></li>`;
    }).join('');
    const isCashOrder = order.paymentMethod === 'cash';
    const canPay = !isCashOrder && !['PAID', 'CANCELLED'].includes(paymentStatus) && customerOrderGroup(order) !== 'cancelled';
    const paymentAction = canPay
        ? `<button type="button" data-payment-order="${escapeClientText(order.id)}" class="rounded-xl bg-amber-500 px-3 py-2 text-xs font-black text-slate-950">${paymentStatus === 'FAILED' || paymentStatus === 'EXPIRED' ? 'Такрори пардохт' : 'Пардохт кардан'}</button>`
        : '';
    const createdAt = order.createdAt
        ? new Date(order.createdAt).toLocaleString(currentLanguage === 'ru' ? 'ru-RU' : 'tg-TJ')
        : order.time || '—';

    return `<article class="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-3">
            <div><p class="font-black text-white">Фармоиш #${escapeClientText(order.orderNumber || '—')}</p><p class="mt-1 text-[10px] text-slate-500">${escapeClientText(createdAt)}</p></div>
            <span class="rounded-lg bg-slate-800 px-2 py-1 text-xs text-amber-300">${escapeClientText(order.status || 'Номаълум')}</span>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-3 text-xs">
            <p class="text-slate-300">Пардохт: <span class="font-bold text-amber-300">${isCashOrder ? 'Нақдӣ — ҳангоми гирифтани фармоиш ба курьер супоред' : paymentLabels[paymentStatus]}</span></p>
            <p class="font-black text-white">${Number(order.totalPrice || 0).toFixed(2)} сомонӣ</p>
        </div>
        <div class="flex flex-wrap gap-2">${paymentAction}</div>
        <details class="rounded-xl border border-slate-800 p-3">
            <summary class="cursor-pointer text-xs font-bold text-slate-300">Чек ва ҷузъиёти фармоиш</summary>
            <div class="mt-3 space-y-2">
                <ul class="space-y-2">${receiptItems || '<li class="text-xs text-slate-500">Рӯйхати маҳсулот дастрас нест.</li>'}</ul>
                <div class="border-t border-slate-800 pt-2 text-xs text-slate-400">
                    <p>Тахфиф: ${Number(order.discountAmount || 0).toFixed(2)} сомонӣ</p>
                    <p>Расонидан: ${Number(order.deliveryFee || 0).toFixed(2)} сомонӣ</p>
                    <p class="mt-1 font-black text-amber-300">Ҳамагӣ: ${Number(order.totalPrice || 0).toFixed(2)} сомонӣ</p>
                </div>
            </div>
        </details>
    </article>`;
}

function renderCustomerOrders(orders) {
    const groups = [
        ['active', 'Фаъол'],
        ['completed', 'Анҷомшуда'],
        ['cancelled', 'Бекоршуда']
    ];
    const list = $('#customer-orders-list');
    list.innerHTML = groups.map(([key, title]) => {
        const groupedOrders = orders.filter(order => customerOrderGroup(order) === key);
        if (!groupedOrders.length) return '';
        return `<section><h4 class="mb-3 text-sm font-black text-amber-300">${title}</h4><div class="space-y-3">${groupedOrders.map(renderCustomerOrderCard).join('')}</div></section>`;
    }).join('') || '<p class="rounded-xl border border-slate-800 p-5 text-center text-sm text-slate-400">Ҳоло фармоише надоред.</p>';
    list.querySelectorAll('[data-payment-order]').forEach(button => {
        button.addEventListener('click', () => startOrderPayment(button.dataset.paymentOrder, button));
    });
}

async function loadCustomerOrders(notifyChanges = false) {
    try {
        const response = await fetch(`${CUSTOMERS_API_URL}/orders`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (response.status === 401) {
            currentCustomer = null;
            customerOrdersCache = [];
            updateCustomerButton(false);
            closeCustomerOrders();
            setCustomerMode('login');
            setOverlay('#customer-modal', true);
            showToast('Сессияи шумо ба анҷом расид. Аз нав ворид шавед.');
            return;
        }
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Таърихи фармоишҳо бор нашуд.');
        const orders = Array.isArray(result.orders) ? result.orders : [];
        customerOrdersCache = orders;
        if (notifyChanges) {
            orders.forEach(order => {
                const stateKey = `${order.status || ''}:${order.paymentStatus || ''}`;
                const previousState = previousCustomerOrderStates.get(order.id);
                if (previousState && previousState !== stateKey) {
                    showToast(`Навсозии фармоиши #${order.orderNumber}: ${order.status || order.paymentStatus}`);
                }
                previousCustomerOrderStates.set(order.id, stateKey);
            });
        } else {
            previousCustomerOrderStates = new Map(orders.map(order => [
                order.id,
                `${order.status || ''}:${order.paymentStatus || ''}`
            ]));
        }
        $('#customer-orders-message').textContent = 'Статусҳо ҳангоми кушода будани ин саҳифа ҳар 15 сония нав мешаванд.';
        renderCustomerOrders(orders);
    } catch (error) {
        $('#customer-orders-message').textContent = error.message || 'Пайвастшавӣ ба сервер имкон надорад.';
    }
}

function openCustomerOrders() {
    if (!currentCustomer) {
        setCustomerMode('login');
        setOverlay('#customer-modal', true);
        return;
    }
    setOverlay('#customer-orders-modal', true);
    loadCustomerOrders();
    clearInterval(customerOrdersTimer);
    customerOrdersTimer = setInterval(() => loadCustomerOrders(true), 15_000);
}

function closeCustomerOrders() {
    clearInterval(customerOrdersTimer);
    customerOrdersTimer = null;
    setOverlay('#customer-orders-modal', false);
}

async function startOrderPayment(orderId, button) {
    const order = customerOrdersCache.find(item => item.id === orderId);
    if (!order) return;
    button.disabled = true;
    try {
        const url = order.paymentId
            ? `${API_BASE}/payments/${encodeURIComponent(order.paymentId)}/retry`
            : `${API_BASE}/payments/create`;
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(order.paymentId ? {} : { orderId })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Пардохт оғоз нашуд.');
        showToast('Дархости пардохт қабул шуд.');
        await loadCustomerOrders();
    } catch (error) {
        showToast(error.message || 'Пардохт ҳоло дастрас нест.');
    } finally {
        button.disabled = false;
    }
}

async function logoutCustomer() {
    try {
        const response = await fetch(`${CUSTOMERS_API_URL}/logout`, {
            method: 'POST',
            headers: { Accept: 'application/json' }
        });
        if (!response.ok && response.status !== 401) {
            const result = await response.json();
            throw new Error(result.message || 'Аз ҳисоб баромадан ноком шуд.');
        }
        currentCustomer = null;
        customerOrdersCache = [];
        ['lazzatCustomerId', 'lazzatCustomerPassword', 'lazzatCustomerName', 'lazzatCustomerPhone', 'lazzatCustomerAddress', 'lazzatOrderId']
            .forEach(key => localStorage.removeItem(key));
        previousCustomerOrderStates.clear();
        updateCustomerButton(false);
        $('#checkout-form').reset();
        $('#customer-form').reset();
        closeCustomerOrders();
        clearInterval(trackingTimer);
        showToast('Шумо аз ҳисоб баромадед.');
    } catch (error) {
        $('#customer-orders-message').textContent = error.message || 'Аз ҳисоб баромадан ноком шуд.';
    }
}

async function openTracking() {
    if (!currentCustomer) {
        setCustomerMode('login');
        setOverlay('#customer-modal', true);
        return;
    }
    setOverlay('#cart-drawer', false);
    setOverlay('#tracking-modal', true);
    await refreshTracking();
    clearInterval(trackingTimer);
    trackingTimer = setInterval(refreshTracking, 5000);
}
function closeTracking() { clearInterval(trackingTimer); setOverlay('#tracking-modal', false); }
async function refreshTracking() {
    const orderId = localStorage.getItem('lazzatOrderId');
    if (!orderId) return;
    try {
        const response = await fetch(`${API_URL}/${encodeURIComponent(orderId)}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Фармоиш ёфт нашуд');
        renderTracking(result.order);
    } catch (error) { $('#tracking-status').textContent = error.message || 'Фармоиш бор нашуд.'; }
}
function renderTracking(order) {
    const status = order.status === 'Бекор шуд' ? 'Бекор шуд' : order.status;
    if (selectedReviewOrderId !== order.id) {
        selectedReviewOrderId = order.id;
        selectedRating = 0;
        $('#review-form').reset();
        $('#review-message').textContent = '';
        $('#review-message').className = 'text-xs';
        $('#review-form textarea').disabled = false;
        $('#review-form button[type="submit"]').disabled = false;
        document.querySelectorAll('#rating-buttons [data-rating]').forEach(item => {
            item.classList.remove('selected');
            item.setAttribute('aria-checked', 'false');
        });
    }
    $('#tracking-order-id').textContent = `Фармоиш #${order.orderNumber || order.id.slice(0, 8)} • ${order.totalPrice} сомонӣ`;
    if (status === 'Бекор шуд') { $('#tracking-status').innerHTML = '<p class="text-sm font-black text-red-400">Ин фармоиш бекор карда шуд.</p>'; return; }
    if (status === 'Нав') { $('#tracking-status').innerHTML = '<p class="text-sm font-black text-amber-400"><i class="fa-solid fa-hourglass-half mr-2"></i>Фармоиш ба ошхона фиристода шуд. Интизори қабул ҳастем.</p>'; $('#received-button').classList.add('hidden'); $('#review-form').classList.add('hidden'); return; }
    const activeIndex = Math.max(0, trackingSteps.indexOf(status));
    $('#tracking-status').innerHTML = `<div class="tracking-status">${trackingSteps.map((step, index) => `<div class="tracking-step ${index <= activeIndex ? 'active' : ''}">${step}</div>`).join('')}</div>`;
    const courierPositions = [{ left: '28%', top: '42%' }, { left: '49%', top: '45%' }, { left: '70%', top: '50%' }, { left: '78%', top: '38%' }];
    const position = courierPositions[activeIndex] || courierPositions[0];
    $('#courier-pin').style.left = position.left; $('#courier-pin').style.top = position.top;
    $('#received-button').classList.toggle('hidden', status !== 'Расонида шуд' || Boolean(order.received));
    $('#review-form').classList.toggle('hidden', !order.received || Boolean(order.review));
    if (order.received && order.review) $('#review-message').textContent = 'Ташаккур барои фикри шумо!';
}
async function markOrderReceived() {
    const orderId = localStorage.getItem('lazzatOrderId');
    const response = await fetch(`${API_URL}/${encodeURIComponent(orderId)}/received`, { method: 'PATCH', headers: { Accept: 'application/json' } });
    const result = await response.json();
    if (!response.ok) return showToast(result.message || 'Амалиёт иҷро нашуд');
    showToast('Гирифтани фармоиш тасдиқ шуд');
    renderTracking(result.order);
}
async function submitReview(event) {
    event.preventDefault();
    if (!selectedRating) return showToast('Аввал ба фармоиш баҳо диҳед');
    const comment = new FormData(event.target).get('comment');
    const orderId = localStorage.getItem('lazzatOrderId');
    const submit = event.target.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
        const response = await fetch(`${API_URL}/${encodeURIComponent(orderId)}/review`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ rating: selectedRating, comment })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Отзыв фиристода нашуд');
        $('#review-message').textContent = 'Ташаккур! Отзыви шумо қабул шуд.';
        $('#review-message').className = 'text-xs text-emerald-400';
        event.target.querySelector('textarea').disabled = true;
        await loadPublicReviews();
        await refreshTracking();
    } catch (error) {
        $('#review-message').textContent = error.message || 'Отзыв фиристода нашуд';
        $('#review-message').className = 'text-xs text-red-400';
    } finally {
        submit.disabled = false;
    }
}
let toastTimer; function showToast(message) { const toast = $('#toast'); toast.textContent = message; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 3200); }