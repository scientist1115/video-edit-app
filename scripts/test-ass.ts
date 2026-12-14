import fs from "node:fs";
import { buildAss } from "../lib/server/ass";
import { defaultCaption, textToDoc } from "../lib/captionLayout";
const c1 = defaultCaption("a", 0, 3, "", "v-emotion-01");
c1.doc = textToDoc("이거 실화냐?\n진짜 대박이다", ["대박"]);
const c2 = defaultCaption("b", 0, 3, "형광펜 강조 테스트", "v-colorpop-01"); c2.doc = textToDoc("형광펜 강조 테스트", ["강조"]); c2.box.y = 0.3;
const c3 = defaultCaption("c", 0, 3, "뉴스 하단바 박스", "g-news-01"); c3.box.y = 0.88;
fs.writeFileSync("/tmp/t/test.ass", buildAss([c1, c2, c3], 1080, 1920, 30));
console.log(fs.readFileSync("/tmp/t/test.ass", "utf8").split("\n").length, "lines");
