import {tr} from "./locale.js";

export const gameOrder = [
  "1일차 메인 매치", "1일차 감옥 매치", "유배지 매치 1", "2일차 메인 매치", "유배지 매치 2",
  "2일차 감옥 매치", "유배지 매치 3", "3일차 메인 매치", "유배지 매치 4", "3일차 감옥 매치",
  "4일차 메인 매치", "유배지 매치 5", "4일차 감옥 매치", "5일차 메인 매치", "유배지 매치 6",
  "5일차 감옥 매치", "유배지 매치 7", "유배지 매치 8", "6일차 메인 매치", "6일차 감옥 매치", "7일차 결승 1경기", "7일차 결승 2경기", "7일차 결승 3경기",
];

export function caseMatches({matches, exile_matches: exileMatches = []}) {
  const stageOrder = new Map(matches.map(({id}, index) => [id, index]));
  const position = ({id, after}) => stageOrder.get(id) ?? ((stageOrder.get(after) ?? matches.length) + 0.5);
  return [...matches, ...exileMatches].sort((first, second) => position(first) - position(second));
}

export function shortModelName(id) {
  if (typeof id !== "string") return id;
  const slash = id.indexOf("/");
  return slash >= 0 ? id.slice(slash + 1) : id;
}

function modelName(id) {
  const short = shortModelName(id);
  const family = short?.match(/^gpt-\d+(?:\.\d+)?-(luna|sol|terra|astra)$/)?.[1];
  return family ? family[0].toUpperCase() + family.slice(1) : short;
}

function caseLabel(record) {
  if (!record.model) return tr("스크립트 실행", "Scripted run");
  const settings = ({model, effort}) => [modelName(model), effort].filter(Boolean).join(" ");
  return [...new Set([record, ...Object.values(record.model_overrides ?? {})].map(settings))].join(" + ");
}

export function caseTitle(record) {
  const models = new Set([record, ...Object.values(record.model_overrides ?? {})].map(({model}) => modelName(model)));
  if (models.has("solar-mini-4-5") && models.has("qwen4-35b-a3b")) {
    return tr("소형 모델이 겨룹니다.", "Compact models compete.");
  }
  if (models.has("solar-mini-4-5")) {
    return tr("경량·효율 모델 6종이 겨룹니다.", "Six lightweight, efficient models compete.");
  }
  if (models.size >= 3) {
    return tr("다양한 종류의 모델이 겨룹니다.", "A variety of models compete.");
  }
  if (models.has("Luna") && models.has("Sol")) {
    return tr("플래그십 모델과 가벼운 모델이 겨룹니다.", "Flagship and lightweight models compete.");
  }
  if (models.size === 1 && models.has("Sol")) {
    return tr("플래그십 모델들이 겨룹니다.", "Flagship models compete.");
  }
  if (models.size === 1 && models.has("Luna")) {
    return tr("빠르고 가벼운 모델이 겨룹니다.", "Fast, lightweight models compete.");
  }
  return caseLabel(record);
}
