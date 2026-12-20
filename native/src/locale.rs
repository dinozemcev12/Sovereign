//! UI translations. Dynamic values (numbers, country and city names) are preserved.
const PHRASES: &[(&str, &str)] = &[
    ("Импорт веб-сохранения", "Import web save"),
    ("Веб-сохранение импортировано", "Web save imported"),
    ("Ошибка импорта", "Import error"),
    ("Персоналии страны", "Country figures"),
    (
        "Из набора портретов страны",
        "From the country's portrait collection",
    ),
    ("Персона страны", "Public figure"),
    ("Лидер", "Leader"),
    ("Поддержка партии", "Party support"),
    ("Поддержка партий", "Party support"),
    ("Правящая", "Ruling"),
    ("Действует", "Active"),
    ("Активно", "Active"),
    ("Ступень", "Tier"),
    ("Недоступно", "Unavailable"),
    ("Не хватает очков", "Not enough points"),
    ("Принять", "Enact"),
    ("Стоимость:", "Cost:"),
    ("Открыть экономику →", "Open economy →"),
    ("Физ.", "Physical"),
    ("Политический строй", "Government"),
    ("Население", "Population"),
    ("Стабильность", "Stability"),
    ("Отношения", "Relations"),
    ("Доход в день", "Daily income"),
    ("Казна", "Treasury"),
    ("день", "day"),
    ("Выберите иностранную страну", "Select a foreign country"),
    ("Политическое действие (80)", "Political action (80)"),
    ("лояльность", "loyalty"),
    ("поддержка", "support"),
    ("Объявить войну", "Declare war"),
    ("Заключить перемирие", "Agree ceasefire"),
    ("Нет общей границы", "No shared border"),
    ("Война объявлена", "Conflict declared"),
    ("Перемирие заключено", "Ceasefire agreed"),
    ("Автосохранение", "Autosave"),
    ("Построенные объекты", "Built projects"),
    ("Промышленность", "Industry"),
    ("Нефть", "Oil"),
    ("Сталь", "Steel"),
    ("Ресурсы", "Resources"),
    ("Председатель партии", "Party chair"),
    ("Политический курс", "Political course"),
    ("Авторитаризм / Демократия", "Authoritarianism / Democracy"),
    ("Левые / Правые", "Left / Right"),
    ("Милитаризм / Пацифизм", "Militarism / Pacifism"),
    ("Глобализм / Национализм", "Globalism / Nationalism"),
    ("Национал-консерватизм", "National conservatism"),
    ("Социал-демократия", "Social democracy"),
    ("Либерализм", "Liberalism"),
    ("Левый популизм", "Left populism"),
    ("Консерватизм", "Conservatism"),
    ("Экологизм", "Environmentalism"),
    ("Кампания (100)", "Campaign (100)"),
    ("Обзор", "Overview"),
    ("Политика", "Politics"),
    ("Полит.", "Politics"),
    ("Эконом.", "Economy"),
    ("Диплом.", "Diplomacy"),
    ("Дипломатия", "Diplomacy"),
    ("Законы", "Laws"),
    ("Закрыть", "Close"),
    ("ПО", "PP"),
    ("Списывается ежедневно", "Charged daily"),
    ("Влияет на стабильность", "Affects stability"),
    (
        "Против вас введены санкции",
        "Sanctions imposed against you",
    ),
    ("Санкции против вас", "Sanctions against you"),
    (
        "Условия соглашения недоступны",
        "Agreement terms unavailable",
    ),
    ("Госуслуги", "Services"),
    ("Бюджет услуг", "Services budget"),
    ("Минимальный", "Minimum"),
    ("Стандартный", "Standard"),
    ("Расширенный", "Expanded"),
    (
        "Расходы списываются ежедневно",
        "Expenses are charged daily",
    ),
    ("Бюджет влияет на стабильность", "Budget affects stability"),
    (
        "Бюджет сокращён из-за нехватки средств",
        "Budget reduced due to insufficient funds",
    ),
    ("Бюджет изменён", "Budget changed"),
    ("В день:", "Per day:"),
    ("Прирост:", "Growth:"),
    ("Задачи развития", "Development goals"),
    ("Задачи", "Goals"),
    ("Построить 3 объекта", "Build 3 structures"),
    (
        "Увеличить внутренний доход на 15%",
        "Raise domestic income by 15%",
    ),
    ("Повысить стабильность на 5%", "Raise stability by 5%"),
    (
        "Заключить торговое соглашение",
        "Establish a trade agreement",
    ),
    (
        "Принять экономический закон второго уровня",
        "Adopt a tier-two economic law",
    ),
    ("Цель выполнена", "Goal completed"),
    ("оч.", "pts"),
    ("млн", "M"),
    (
        "Недостаточно средств или достигнут лимит",
        "Insufficient funds or limit reached",
    ),
    (
        "Переговоры уже идут или недоступны",
        "Negotiations already active or unavailable",
    ),
    (
        "Переговоры завершены без соглашения",
        "Negotiations ended without agreement",
    ),
    ("Новое дипломатическое предложение", "New diplomatic offer"),
    ("Предложение отправлено", "Proposal sent"),
    ("Соглашение принято", "Agreement accepted"),
    ("Нет активных предложений", "No active proposals"),
    ("Торговое соглашение", "Trade agreement"),
    ("Снятие санкций", "Lift sanctions"),
    ("Передача участка", "Parcel transfer"),
    ("Осталось часов:", "Hours remaining:"),
    ("Встречное предложение", "Counteroffer"),
    ("Ожидание ответа", "Awaiting response"),
    ("Вернуться к управлению", "Return to management"),
    ("Запросить снятие санкций", "Request sanctions relief"),
    ("Предложить торговлю", "Propose trade"),
    ("Ответ недоступен", "Response unavailable"),
    ("Переговоры", "Negotiations"),
    ("Население:", "Population:"),
    ("Строительство / Снос ▾", "Build / Demolish ▾"),
    ("Снос / Строительство ▾", "Demolish / Build ▾"),
    ("Бонус построек", "Building bonus"),
    ("Отклонить", "Reject"),
    ("Принять", "Accept"),
    ("Дипломатическая", "Diplomatic"),
    (
        "Контур пересекает границу или недоступен",
        "Outline crosses the border or is unavailable",
    ),
    ("Добавьте точки контура", "Add outline points"),
    ("Территория передана", "Territory transferred"),
    (
        "Точка вне выбранной территории",
        "Point outside the selected territory",
    ),
    ("Передача территории", "Territory transfer"),
    ("Нажимайте точки на карте", "Click points on the map"),
    ("ПКМ — убрать точку", "Right-click to remove a point"),
    ("Точек:", "Points:"),
    ("Подтвердить", "Confirm"),
    ("Отмена", "Cancel"),
    ("Выбор страны", "Country selection"),
    ("Играть за эту страну", "Play as this country"),
    ("Экономический отчёт", "Economic report"),
    ("Постройки и законы", "Buildings and laws"),
    ("Передать участок", "Transfer territory"),
    ("Запросить участок", "Request territory"),
    ("Сохранить", "Save"),
    ("Загрузить", "Load"),
    ("Карта", "Map"),
    ("Партии", "Parties"),
    ("Пуск", "Play"),
    ("Язык / Language: RU / EN", "Language: RU / EN"),
    ("Людские ресурсы", "Manpower"),
    ("Только волонтёры", "Volunteers only"),
    ("Ограниченный призыв", "Limited conscription"),
    ("Всеобщий призыв", "Universal conscription"),
    ("Продлённая служба", "Extended service"),
    ("Тотальная мобилизация", "Total mobilization"),
    ("Военная экономика", "War economy"),
    ("Призывники:", "Manpower:"),
    ("Напряжённость:", "Tension:"),
    ("Расторгнуть союз", "Dissolve alliance"),
    ("Союз (25)", "Alliance (25)"),
    ("Государственная стратегия", "Grand Strategy"),
    ("Новая игра", "New game"),
    ("Загрузить игру", "Load game"),
    (
        "Enter — новая игра   F9 — загрузить",
        "Enter — new game   F9 — load",
    ),
    (
        "Недостаточно очков или переход недоступен",
        "Insufficient points or transition unavailable",
    ),
    (
        "Город вне страны или недостаточно средств",
        "City outside the country or insufficient funds",
    ),
    (
        "Сохранение не найдено или повреждено",
        "Save not found or corrupted",
    ),
    ("P — вернуться к экономике", "P — return to economy"),
    ("Кампания стоит 100 очков", "Campaign costs 100 points"),
    ("Улучшить отношения (15)", "Improve relations (15)"),
    ("Ухудшить отношения (10)", "Worsen relations (10)"),
    ("Референдум завершён", "Referendum completed"),
    ("Референдум недоступен", "Referendum unavailable"),
    ("Выберите город на карте", "Select a city on the map"),
    ("Сохранение повреждено", "Save is corrupted"),
    ("Недостаточно очков", "Insufficient points"),
    ("Постройка завершена", "Building completed"),
    ("Постройка снесена", "Building demolished"),
    ("Снос недоступен", "Demolition unavailable"),
    ("Действие выполнено", "Action completed"),
    ("Действие недоступно", "Action unavailable"),
    ("Кампания начата", "Campaign started"),
    ("Закон принят", "Law enacted"),
    ("Выберите страну", "Select a country"),
    ("Игра сохранена", "Game saved"),
    ("Игра загружена", "Game loaded"),
    ("Снос построек", "Demolish buildings"),
    ("Нажмите на постройку", "Select a building"),
    ("Esc — закрыть", "Esc — close"),
    ("Политические партии", "Political parties"),
    ("Референдум (250)", "Referendum (250)"),
    ("Улучшить отношения", "Improve relations"),
    ("Ухудшить отношения", "Worsen relations"),
    ("Закрыть торговлю", "End trade"),
    ("Торговля (15)", "Trade (15)"),
    ("Снять санкции", "Lift sanctions"),
    ("Санкции (15)", "Sanctions (15)"),
    ("Экономические законы", "Economic laws"),
    ("Вольная экономика", "Laissez-faire"),
    ("Регулируемый рынок", "Regulated market"),
    ("Госкапитализм", "State capitalism"),
    ("Плановая экономика", "Planned economy"),
    ("Электростанция", "Power plant"),
    ("Агрокомплекс", "Farm"),
    ("Инфраструктура", "Infrastructure"),
    ("Завод", "Factory"),
    ("Шахта", "Mine"),
    ("Постройки", "Buildings"),
    ("Дипломатия", "Diplomacy"),
    ("Отношения:", "Relations:"),
    ("Стабильность:", "Stability:"),
    ("Казна:", "Treasury:"),
    ("Доход:", "Income:"),
    ("млн/д", "M/day"),
    ("млн", "M"),
    ("Очки:", "Points:"),
    ("Власть:", "Ruling party:"),
    ("Ошибка:", "Error:"),
    ("Рельеф · равнины", "Terrain · plains"),
    ("Рельеф · холмы", "Terrain · hills"),
    ("Рельеф · горы", "Terrain · mountains"),
    ("Политическая", "Political"),
    ("Экономика", "Economy"),
    ("Спутник", "Satellite"),
    ("Рельеф", "Terrain"),
    ("Пауза", "Paused"),
    ("Время", "Time"),
    ("M: карта", "M: map"),
    ("P: партии", "P: parties"),
    ("Пробел: пауза", "Space: pause"),
    ("F5/F9: сохранение", "F5/F9: save/load"),
    ("Дата вне диапазона", "Date out of range"),
    ("Национальная партия", "National Party"),
    (
        "Партия национального развития",
        "National Development Party",
    ),
    ("Союз возрождения", "Revival Union"),
    ("Социал-демократическая партия", "Social Democratic Party"),
    ("Лейбористская партия", "Labour Party"),
    ("Партия труда", "Workers' Party"),
    ("Либеральная партия", "Liberal Party"),
    ("Демократический союз", "Democratic Union"),
    ("Партия свободы", "Freedom Party"),
    ("Народная партия", "People's Party"),
    ("Союз трудящихся", "Workers' Union"),
    ("Партия справедливости", "Justice Party"),
    ("Консервативная партия", "Conservative Party"),
    ("Партия порядка", "Order Party"),
    ("Союз традиций", "Tradition Union"),
    ("Партия зелёных", "Green Party"),
    ("Экологическая партия", "Ecological Party"),
    ("Союз зелёного развития", "Green Development Union"),
];

/// Translate a UI label or a formatted UI string. Pass the current language flag.
/// Country names should be selected using Country.name / Country.name_ru instead.
pub fn translate(text: &str, english: bool) -> String {
    if !english {
        return text.to_owned();
    }
    let mut result = text.to_owned();
    for &(ru, en) in PHRASES {
        if result.contains(ru) {
            result = result.replace(ru, en);
        }
    }
    result
}

pub fn country_name<'a>(english_name: &'a str, russian_name: &'a str, english: bool) -> &'a str {
    if english {
        english_name
    } else {
        russian_name
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn labels_and_formatted_values() {
        assert_eq!(translate("Очки: 12.5", true), "Points: 12.5");
        assert_eq!(translate("Вольная экономика", true), "Laissez-faire");
        assert_eq!(
            translate("Рельеф · горы  |  M: карта", true),
            "Terrain · mountains  |  M: map"
        );
        assert_eq!(
            translate("Политические партии", false),
            "Политические партии"
        );
        assert_eq!(country_name("France", "Франция", true), "France");
        assert_eq!(translate("Людские ресурсы ▾", true), "Manpower ▾");
        assert_eq!(translate("Призывники: 125", true), "Manpower: 125");
        assert_eq!(translate("Военная экономика", true), "War economy");
    }
    #[test]
    fn transfer_confirmation_and_toolbar() {
        for (ru, en) in [
            ("Выбор страны", "Country selection"),
            ("Играть за эту страну", "Play as this country"),
            ("Передача территории", "Territory transfer"),
            (
                "Контур пересекает границу или недоступен",
                "Outline crosses the border or is unavailable",
            ),
            ("Точек: 3", "Points: 3"),
            ("Экономический отчёт", "Economic report"),
            ("Постройки и законы", "Buildings and laws"),
            ("Запросить участок", "Request territory"),
            ("Карта", "Map"),
            ("Партии", "Parties"),
            ("Сохранить", "Save"),
            ("Загрузить", "Load"),
        ] {
            assert_eq!(translate(ru, true), en);
            assert_eq!(translate(ru, false), ru);
        }
    }
}
