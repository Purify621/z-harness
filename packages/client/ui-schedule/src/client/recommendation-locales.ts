/** Copy for the recommended tasks shown in the empty task catalog. */

/** English recommendation copy. */
export const recommendationEn = {
  'recommend.heading': 'Recommended',
  'recommend.dailyBrief.title': 'Daily brief',
  'recommend.dailyBrief.description': 'Recent changes in the workspace and what needs follow-up, with what to do first today.',
  'recommend.dailyBrief.schedule': 'Weekdays at 9:00',
  'recommend.dailyBrief.prompt': 'Create an automation task named "Daily brief": every weekday at 9:00, review the last 24 hours of changes in the current workspace and list what needs my follow-up and what to do first today; when the workspace is a code repository, also cover new commits, pull requests awaiting my review, and failing CI.',
  'recommend.weeklyReview.title': 'Weekly review',
  'recommend.weeklyReview.description': 'Your work in the workspace this week, with loose ends and what to do first next week.',
  'recommend.weeklyReview.schedule': 'Fridays at 16:00',
  'recommend.weeklyReview.prompt': 'Create an automation task named "Weekly review": every Friday at 16:00, review what I did in the current workspace this week and list what is still unfinished and what to do first next week; when the workspace is a code repository, look only at my commits this week and the pull requests I opened that were merged this week or are still open. Summarize here only; do not change files in the workspace.',
  'recommend.weather.title': 'Weather and travel',
  'recommend.weather.description': 'Weather for today and the next three days, with a note when an umbrella or warmer clothes are needed.',
  'recommend.weather.schedule': 'Daily at 7:30',
  'recommend.weather.prompt': 'Create an automation task named "Weather and travel": every day at 7:30, tell me the weather in my city for today and the next three days, and call out when I should bring an umbrella, dress warmer, or expect travel disruption. Before creating it, ask me for my city.',
  'recommend.workout.title': 'Weekly workout plan',
  'recommend.workout.description': 'Plan next week\'s workouts around your goals and training days.',
  'recommend.workout.schedule': 'Sundays at 20:00',
  'recommend.workout.prompt': 'Create an automation task named "Weekly workout plan": every Sunday at 20:00, plan my workouts for next week around my goals and the days I can train, without asking me anything when it runs. Before creating it, ask me about my goals, how many days a week I can train, which days I am free, and where I train.',
} as const

/** Simplified Chinese recommendation copy. */
export const recommendationZh: Record<keyof typeof recommendationEn, string> = {
  'recommend.heading': '推荐',
  'recommend.dailyBrief.title': '每日简报',
  'recommend.dailyBrief.description': '汇总工作区最近的变化和待跟进的事，列出今天先做什么。',
  'recommend.dailyBrief.schedule': '工作日 9:00',
  'recommend.dailyBrief.prompt': '创建一个名为「每日简报」的自动化任务：每个工作日 9:00 查看当前工作区过去 24 小时的变化，列出需要我跟进的事和今天先做的事；工作区是代码仓库时，也看新提交、待我评审的 PR 和失败的 CI。',
  'recommend.weeklyReview.title': '每周回顾',
  'recommend.weeklyReview.description': '回顾自己这周在工作区做的事，列出没收尾的事和下周先做什么。',
  'recommend.weeklyReview.schedule': '周五 16:00',
  'recommend.weeklyReview.prompt': '创建一个名为「每周回顾」的自动化任务：每周五 16:00 回顾我这一周在当前工作区做了什么，列出还没收尾的事和下周先做的事；工作区是代码仓库时，只看我这周的提交，以及我提的、这周合入或还开着的 PR。只在这里汇总，不改工作区里的文件。',
  'recommend.weather.title': '天气和出行',
  'recommend.weather.description': '今天和接下来三天的天气，要带伞或加衣时提一句。',
  'recommend.weather.schedule': '每天 7:30',
  'recommend.weather.prompt': '创建一个名为「天气和出行」的自动化任务：每天 7:30 告诉我所在城市今天和接下来三天的天气，要带伞、加衣或出行受影响时单独提一句。创建前先问我城市。',
  'recommend.workout.title': '一周运动计划',
  'recommend.workout.description': '按目标和每周能练的日子排好下周的运动计划。',
  'recommend.workout.schedule': '周日 20:00',
  'recommend.workout.prompt': '创建一个名为「一周运动计划」的自动化任务：每周日 20:00 按我的目标和每周能练的日子排好下周的运动计划，运行时不再问我。创建前先问我目标、每周能练几天、哪几天有空、在哪练。',
}

/** Japanese recommendation copy. */
export const recommendationJa: Record<keyof typeof recommendationEn, string> = {
  'recommend.heading': 'おすすめ',
  'recommend.dailyBrief.title': 'デイリーブリーフィング',
  'recommend.dailyBrief.description': 'ワークスペースの最近の変化とフォローが必要なことをまとめ、今日最初にやることを挙げます。',
  'recommend.dailyBrief.schedule': '平日 9:00',
  'recommend.dailyBrief.prompt': '「デイリーブリーフィング」という名前の自動化タスクを作成してください。平日は毎日 9:00 に、現在のワークスペースの過去24時間の変化を確認し、私がフォローすべきことと今日最初にやることを挙げてください。ワークスペースがコードリポジトリの場合は、新しいコミット、私のレビュー待ちのプルリクエスト、失敗した CI も確認してください。',
  'recommend.weeklyReview.title': '週次レビュー',
  'recommend.weeklyReview.description': '今週ワークスペースで自分がしたことを振り返り、やり残したことと来週最初にやることを挙げます。',
  'recommend.weeklyReview.schedule': '毎週金曜日 16:00',
  'recommend.weeklyReview.prompt': '「週次レビュー」という名前の自動化タスクを作成してください。毎週金曜日の 16:00 に、今週私が現在のワークスペースでしたことを振り返り、まだ終わっていないことと来週最初にやることを挙げてください。ワークスペースがコードリポジトリの場合は、今週の私のコミットと、私が作成したプルリクエストのうち今週マージされたものとまだオープンのものだけを確認してください。まとめはここでだけ行い、ワークスペースのファイルは変更しないでください。',
  'recommend.weather.title': '天気とお出かけ',
  'recommend.weather.description': '今日と今後3日間の天気を伝え、傘や暖かい服装が必要なときはひと言添えます。',
  'recommend.weather.schedule': '毎日 7:30',
  'recommend.weather.prompt': '「天気とお出かけ」という名前の自動化タスクを作成してください。毎日 7:30 に、私のいる都市の今日と今後3日間の天気を教えてください。傘を持っていくべきとき、暖かい服装にすべきとき、交通の乱れが予想されるときは、そのことをひと言添えてください。作成する前に、私のいる都市を聞いてください。',
  'recommend.workout.title': '1週間の運動プラン',
  'recommend.workout.description': '目標と運動できる曜日に合わせて、翌週の運動プランを立てます。',
  'recommend.workout.schedule': '毎週日曜日 20:00',
  'recommend.workout.prompt': '「1週間の運動プラン」という名前の自動化タスクを作成してください。毎週日曜日の 20:00 に、私の目標と運動できる曜日に合わせて翌週の運動プランを立ててください。実行時には私に質問しないでください。作成する前に、目標、週に何日運動できるか、何曜日が空いているか、どこで運動するかを私に聞いてください。',
}

/** Spanish recommendation copy. */
export const recommendationEs: Record<keyof typeof recommendationEn, string> = {
  'recommend.heading': 'Recomendadas',
  'recommend.dailyBrief.title': 'Resumen diario',
  'recommend.dailyBrief.description': 'Cambios recientes en el espacio de trabajo y pendientes de seguimiento, con lo primero que hacer hoy.',
  'recommend.dailyBrief.schedule': 'De lunes a viernes a las 9:00',
  'recommend.dailyBrief.prompt': 'Crea una tarea de automatización llamada «Resumen diario»: de lunes a viernes a las 9:00, revisa los cambios de las últimas 24 horas en el espacio de trabajo actual y enumera lo que requiere mi seguimiento y lo primero que debo hacer hoy; si el espacio de trabajo es un repositorio de código, incluye también los commits nuevos, los pull requests pendientes de mi revisión y los fallos de CI.',
  'recommend.weeklyReview.title': 'Revisión semanal',
  'recommend.weeklyReview.description': 'Tu trabajo de la semana en el espacio de trabajo, con lo pendiente y lo primero que hacer la próxima semana.',
  'recommend.weeklyReview.schedule': 'Los viernes a las 16:00',
  'recommend.weeklyReview.prompt': 'Crea una tarea de automatización llamada «Revisión semanal»: todos los viernes a las 16:00, repasa lo que hice esta semana en el espacio de trabajo actual y enumera lo que queda pendiente y lo primero que debo hacer la próxima semana; si el espacio de trabajo es un repositorio de código, revisa solo mis commits de esta semana y los pull requests que abrí que se fusionaron esta semana o siguen abiertos. Haz el resumen solo aquí; no modifiques archivos del espacio de trabajo.',
  'recommend.weather.title': 'Clima y desplazamientos',
  'recommend.weather.description': 'El clima de hoy y de los próximos tres días, con un aviso cuando haga falta paraguas o más abrigo.',
  'recommend.weather.schedule': 'Diariamente a las 7:30',
  'recommend.weather.prompt': 'Crea una tarea de automatización llamada «Clima y desplazamientos»: todos los días a las 7:30, dime el clima de mi ciudad para hoy y los próximos tres días, y avísame cuando deba llevar paraguas, abrigarme más o esperar problemas en los desplazamientos. Antes de crearla, pregúntame cuál es mi ciudad.',
  'recommend.workout.title': 'Plan de entrenamiento semanal',
  'recommend.workout.description': 'Planifica los entrenamientos de la próxima semana según tus objetivos y tus días de entrenamiento.',
  'recommend.workout.schedule': 'Los domingos a las 20:00',
  'recommend.workout.prompt': 'Crea una tarea de automatización llamada «Plan de entrenamiento semanal»: todos los domingos a las 20:00, planifica mis entrenamientos de la próxima semana según mis objetivos y los días en que puedo entrenar, sin preguntarme nada cuando se ejecute. Antes de crearla, pregúntame por mis objetivos, cuántos días a la semana puedo entrenar, qué días tengo libres y dónde entreno.',
}

/** French recommendation copy. */
export const recommendationFr: Record<keyof typeof recommendationEn, string> = {
  'recommend.heading': 'Recommandées',
  'recommend.dailyBrief.title': 'Résumé quotidien',
  'recommend.dailyBrief.description': 'Changements récents dans l\'espace de travail et points à suivre, avec les priorités du jour.',
  'recommend.dailyBrief.schedule': 'Du lundi au vendredi à 9:00',
  'recommend.dailyBrief.prompt': 'Crée une tâche d\'automatisation nommée « Résumé quotidien » : du lundi au vendredi à 9:00, passe en revue les changements des dernières 24 heures dans l\'espace de travail actuel et liste ce qui demande mon suivi et ce que je dois faire en premier aujourd\'hui ; si l\'espace de travail est un dépôt de code, couvre aussi les nouveaux commits, les pull requests en attente de ma revue et les échecs de CI.',
  'recommend.weeklyReview.title': 'Bilan hebdomadaire',
  'recommend.weeklyReview.description': 'Votre travail de la semaine dans l\'espace de travail, avec ce qui reste à terminer et les priorités de la semaine prochaine.',
  'recommend.weeklyReview.schedule': 'Le vendredi à 16:00',
  'recommend.weeklyReview.prompt': 'Crée une tâche d\'automatisation nommée « Bilan hebdomadaire » : tous les vendredis à 16:00, passe en revue ce que j\'ai fait cette semaine dans l\'espace de travail actuel et liste ce qui reste à terminer et ce que je dois faire en premier la semaine prochaine ; si l\'espace de travail est un dépôt de code, ne regarde que mes commits de la semaine et les pull requests que j\'ai ouvertes qui ont été fusionnées cette semaine ou sont encore ouvertes. Fais le résumé ici uniquement ; ne modifie pas les fichiers de l\'espace de travail.',
  'recommend.weather.title': 'Météo et déplacements',
  'recommend.weather.description': 'Météo du jour et des trois prochains jours, avec un rappel s\'il faut un parapluie ou des vêtements plus chauds.',
  'recommend.weather.schedule': 'Tous les jours à 7:30',
  'recommend.weather.prompt': 'Crée une tâche d\'automatisation nommée « Météo et déplacements » : tous les jours à 7:30, donne-moi la météo de ma ville pour aujourd\'hui et les trois prochains jours, et préviens-moi quand je dois prendre un parapluie, me couvrir davantage ou m\'attendre à des perturbations dans les transports. Avant de la créer, demande-moi ma ville.',
  'recommend.workout.title': 'Plan d\'entraînement hebdomadaire',
  'recommend.workout.description': 'Planifie les entraînements de la semaine prochaine selon tes objectifs et tes jours d\'entraînement.',
  'recommend.workout.schedule': 'Le dimanche à 20:00',
  'recommend.workout.prompt': 'Crée une tâche d\'automatisation nommée « Plan d\'entraînement hebdomadaire » : tous les dimanches à 20:00, planifie mes entraînements de la semaine suivante en fonction de mes objectifs et des jours où je peux m\'entraîner, sans me poser de question pendant l\'exécution. Avant de la créer, demande-moi mes objectifs, combien de jours par semaine je peux m\'entraîner, quels jours je suis libre et où je m\'entraîne.',
}

/** German recommendation copy. */
export const recommendationDe: Record<keyof typeof recommendationEn, string> = {
  'recommend.heading': 'Empfohlen',
  'recommend.dailyBrief.title': 'Tagesüberblick',
  'recommend.dailyBrief.description': 'Aktuelle Änderungen im Arbeitsbereich und offene Punkte, dazu, was heute zuerst ansteht.',
  'recommend.dailyBrief.schedule': 'Mo–Fr um 9:00',
  'recommend.dailyBrief.prompt': 'Erstelle eine Automatisierungsaufgabe namens „Tagesüberblick“: Prüfe montags bis freitags um 9:00 Uhr die Änderungen der letzten 24 Stunden im aktuellen Arbeitsbereich und liste auf, was ich nachverfolgen muss und was heute zuerst ansteht; ist der Arbeitsbereich ein Code-Repository, berücksichtige auch neue Commits, auf mein Review wartende Pull Requests und fehlgeschlagene CI-Läufe.',
  'recommend.weeklyReview.title': 'Wochenrückblick',
  'recommend.weeklyReview.description': 'Die eigene Arbeit dieser Woche im Arbeitsbereich, dazu offene Punkte und was nächste Woche zuerst ansteht.',
  'recommend.weeklyReview.schedule': 'Freitags um 16:00',
  'recommend.weeklyReview.prompt': 'Erstelle eine Automatisierungsaufgabe namens „Wochenrückblick“: Blicke freitags um 16:00 Uhr darauf zurück, was ich diese Woche im aktuellen Arbeitsbereich gemacht habe, und liste auf, was noch offen ist und was nächste Woche zuerst ansteht; ist der Arbeitsbereich ein Code-Repository, berücksichtige nur meine Commits dieser Woche und die von mir eröffneten Pull Requests, die diese Woche gemergt wurden oder noch offen sind. Fasse alles nur hier zusammen; ändere keine Dateien im Arbeitsbereich.',
  'recommend.weather.title': 'Wetter und Verkehr',
  'recommend.weather.description': 'Das Wetter für heute und die nächsten drei Tage, mit Hinweis, wenn ein Schirm oder wärmere Kleidung nötig ist.',
  'recommend.weather.schedule': 'Täglich um 7:30',
  'recommend.weather.prompt': 'Erstelle eine Automatisierungsaufgabe namens „Wetter und Verkehr“: Sag mir täglich um 7:30 Uhr das Wetter in meiner Stadt für heute und die nächsten drei Tage und weise mich darauf hin, wenn ich einen Schirm mitnehmen, mich wärmer anziehen oder mit Verkehrsbehinderungen rechnen sollte. Frag mich vor dem Erstellen nach meiner Stadt.',
  'recommend.workout.title': 'Wöchentlicher Trainingsplan',
  'recommend.workout.description': 'Plant die Trainingseinheiten der nächsten Woche passend zu deinen Zielen und Trainingstagen.',
  'recommend.workout.schedule': 'Sonntags um 20:00',
  'recommend.workout.prompt': 'Erstelle eine Automatisierungsaufgabe namens „Wöchentlicher Trainingsplan“: Plane sonntags um 20:00 Uhr meine Trainingseinheiten für die nächste Woche passend zu meinen Zielen und den Tagen, an denen ich trainieren kann, ohne mich bei der Ausführung etwas zu fragen. Frag mich vor dem Erstellen nach meinen Zielen, wie viele Tage pro Woche ich trainieren kann, an welchen Tagen ich frei bin und wo ich trainiere.',
}

/** Russian recommendation copy. */
export const recommendationRu: Record<keyof typeof recommendationEn, string> = {
  'recommend.heading': 'Рекомендуемые',
  'recommend.dailyBrief.title': 'Ежедневная сводка',
  'recommend.dailyBrief.description': 'Недавние изменения в рабочем пространстве и то, что требует внимания, а также первоочередные дела на сегодня.',
  'recommend.dailyBrief.schedule': 'По будням в 9:00',
  'recommend.dailyBrief.prompt': 'Создай задачу автоматизации под названием «Ежедневная сводка»: по будням в 9:00 просматривай изменения в текущем рабочем пространстве за последние 24 часа и перечисляй, что требует моего внимания и с чего начать сегодня; если рабочее пространство — репозиторий кода, учитывай также новые коммиты, пул-реквесты, ожидающие моего ревью, и сбои CI.',
  'recommend.weeklyReview.title': 'Еженедельный обзор',
  'recommend.weeklyReview.description': 'Ваша работа за неделю в рабочем пространстве, незавершённые дела и первоочередные задачи на следующую неделю.',
  'recommend.weeklyReview.schedule': 'По пятницам в 16:00',
  'recommend.weeklyReview.prompt': 'Создай задачу автоматизации под названием «Еженедельный обзор»: по пятницам в 16:00 просматривай мою работу за эту неделю в текущем рабочем пространстве и перечисляй, что ещё не завершено и с чего начать на следующей неделе; если рабочее пространство — репозиторий кода, учитывай только мои коммиты за неделю и мои пул-реквесты, объединённые на этой неделе или ещё открытые. Сводку пиши только здесь; файлы в рабочем пространстве не меняй.',
  'recommend.weather.title': 'Погода и поездки',
  'recommend.weather.description': 'Погода на сегодня и ближайшие три дня, с пометкой, когда нужен зонт или одежда потеплее.',
  'recommend.weather.schedule': 'Ежедневно в 7:30',
  'recommend.weather.prompt': 'Создай задачу автоматизации под названием «Погода и поездки»: ежедневно в 7:30 сообщай мне погоду в моём городе на сегодня и ближайшие три дня и отдельно предупреждай, если стоит взять зонт, одеться теплее или ожидать проблем с транспортом. Перед созданием спроси у меня, в каком я городе.',
  'recommend.workout.title': 'План тренировок на неделю',
  'recommend.workout.description': 'Составляет план тренировок на следующую неделю с учётом целей и дней для тренировок.',
  'recommend.workout.schedule': 'По воскресеньям в 20:00',
  'recommend.workout.prompt': 'Создай задачу автоматизации под названием «План тренировок на неделю»: по воскресеньям в 20:00 составляй мне план тренировок на следующую неделю с учётом моих целей и дней, когда я могу тренироваться, ничего не спрашивая у меня во время запуска. Перед созданием спроси у меня о целях, сколько дней в неделю я могу тренироваться, какие дни у меня свободны и где тренируюсь.',
}

/** Portuguese recommendation copy. */
export const recommendationPt: Record<keyof typeof recommendationEn, string> = {
  'recommend.heading': 'Recomendadas',
  'recommend.dailyBrief.title': 'Resumo diário',
  'recommend.dailyBrief.description': 'Mudanças recentes no espaço de trabalho e o que precisa de acompanhamento, com o que fazer primeiro hoje.',
  'recommend.dailyBrief.schedule': 'Segunda a sexta às 9:00',
  'recommend.dailyBrief.prompt': 'Crie uma tarefa de automação chamada “Resumo diário”: de segunda a sexta às 9:00, revise as mudanças das últimas 24 horas no espaço de trabalho atual e liste o que precisa do meu acompanhamento e o que fazer primeiro hoje; se o espaço de trabalho for um repositório de código, inclua também os novos commits, os pull requests aguardando minha revisão e as falhas de CI.',
  'recommend.weeklyReview.title': 'Revisão semanal',
  'recommend.weeklyReview.description': 'Seu trabalho da semana no espaço de trabalho, com o que ficou pendente e o que fazer primeiro na próxima semana.',
  'recommend.weeklyReview.schedule': 'Sextas às 16:00',
  'recommend.weeklyReview.prompt': 'Crie uma tarefa de automação chamada “Revisão semanal”: toda sexta-feira às 16:00, revise o que eu fiz esta semana no espaço de trabalho atual e liste o que ainda está pendente e o que fazer primeiro na próxima semana; se o espaço de trabalho for um repositório de código, veja só os meus commits da semana e os pull requests que eu abri que foram mesclados esta semana ou continuam abertos. Faça o resumo só aqui; não altere arquivos do espaço de trabalho.',
  'recommend.weather.title': 'Clima e deslocamentos',
  'recommend.weather.description': 'O clima de hoje e dos próximos três dias, com um aviso quando for preciso guarda-chuva ou mais agasalho.',
  'recommend.weather.schedule': 'Diariamente às 7:30',
  'recommend.weather.prompt': 'Crie uma tarefa de automação chamada “Clima e deslocamentos”: todos os dias às 7:30, me diga o clima da minha cidade para hoje e os próximos três dias e avise quando eu precisar levar guarda-chuva, me agasalhar mais ou me preparar para problemas nos deslocamentos. Antes de criá-la, me pergunte qual é a minha cidade.',
  'recommend.workout.title': 'Plano de treino semanal',
  'recommend.workout.description': 'Planeja os treinos da próxima semana de acordo com seus objetivos e dias de treino.',
  'recommend.workout.schedule': 'Domingos às 20:00',
  'recommend.workout.prompt': 'Crie uma tarefa de automação chamada “Plano de treino semanal”: todo domingo às 20:00, planeje meus treinos da próxima semana de acordo com meus objetivos e os dias em que posso treinar, sem me perguntar nada durante a execução. Antes de criá-la, me pergunte quais são meus objetivos, quantos dias por semana posso treinar, quais dias tenho livres e onde treino.',
}
