import { describe, expect, it } from "vitest";
import {
  classifyDeliveryItem,
  DEFAULT_DELIVERY_RULES,
  normalizeDeliveryItemName,
  splitDeliveryCombo,
  type DeliveryCategoryRule,
} from "./delivery-smart-routing";

describe("delivery smart routing", () => {
  it("prefers the longer matching suffix", () => {
    const rules: DeliveryCategoryRule[] = [
      { id: "short", name: "短字尾", suffixes: ["麵"] },
      { id: "long", name: "長字尾", suffixes: ["烏龍麵"] },
    ];

    expect(classifyDeliveryItem("招牌烏龍麵", rules)).toEqual({ id: "long", name: "長字尾" });
  });

  it("supports negative suffix exclusions prefixed with a minus", () => {
    const rules: DeliveryCategoryRule[] = [
      { id: "soup", name: "湯品", suffixes: ["湯", "-酸辣湯"] },
      { id: "other", name: "其他湯品", suffixes: ["湯"] },
    ];

    expect(classifyDeliveryItem("酸辣湯", rules)).toEqual({ id: "other", name: "其他湯品" });
    expect(classifyDeliveryItem("魚丸湯", rules)).toEqual({ id: "soup", name: "湯品" });
  });

  it("removes bracketed notes and whitespace before matching", () => {
    expect(normalizeDeliveryItemName("  招牌（大份） 烏龍麵  ")).toBe("招牌烏龍麵");
    expect(classifyDeliveryItem(" 招牌（大份） 烏龍麵 ")).toEqual({ id: "noodles", name: "麵" });
  });

  it("splits categorized combo parts across supported separators", () => {
    expect(splitDeliveryCombo("牛肉湯 ＋ 炒飯&紅茶／雞排")).toEqual(["牛肉湯", "炒飯", "紅茶", "雞排"]);
    expect(splitDeliveryCombo("滷肉飯附燙青菜")).toEqual(["滷肉飯", "燙青菜"]);
  });

  it("does not split taste notes or preparation annotations", () => {
    expect(splitDeliveryCombo("珍珠奶茶去冰微糖加辣")).toBeNull();
    expect(splitDeliveryCombo("珍珠奶茶（去冰／微糖）")).toBeNull();
    expect(splitDeliveryCombo("珍珠奶茶加辣")).toBeNull();
  });

  it("rejects a combo if any part is not classified", () => {
    expect(splitDeliveryCombo("牛肉湯+神秘新品")).toBeNull();
  });

  it("provides the six Taiwan food-service starter categories", () => {
    expect(DEFAULT_DELIVERY_RULES.map(({ id, name }) => [id, name])).toEqual([
      ["soup-hotpot", "湯／鍋"],
      ["rice-staples", "飯／主食"],
      ["noodles", "麵"],
      ["fried-snacks", "炸物／點心"],
      ["drinks", "飲品"],
      ["sides-vegetables", "小菜／青菜"],
    ]);
    expect([
      classifyDeliveryItem("牛肉湯")?.name,
      classifyDeliveryItem("滷肉飯")?.name,
      classifyDeliveryItem("烏龍麵")?.name,
      classifyDeliveryItem("鹽酥雞")?.name,
      classifyDeliveryItem("珍珠奶茶")?.name,
      classifyDeliveryItem("燙青菜")?.name,
    ]).toEqual(["湯／鍋", "飯／主食", "麵", "炸物／點心", "飲品", "小菜／青菜"]);
  });
});
