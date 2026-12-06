import { normalizePosState, type PosState } from "./types";
const id = (s: string) => s;
export const seedState: PosState = normalizePosState({
  categories: [
    { id: id("hotpot"), name: "鍋物", color: "#F5B341", sort: 0 },
    { id: id("staple"), name: "主食", color: "#F7CD79", sort: 1 },
    { id: id("drink"), name: "飲品", color: "#C6DED0", sort: 2 },
    { id: id("side"), name: "小菜", color: "#E9C9AF", sort: 3 },
    { id: id("dessert"), name: "甜點", color: "#ECD4E7", sort: 4 },
  ],
  products: [
    { id: "p1", name: "梅花豬鍋", subtitle: "台灣豬肉・人氣推薦", price: 260, categoryId: "hotpot", groupIds: ["g-spicy", "g-extra"], active: true },
    { id: "p2", name: "牛五花鍋", subtitle: "美國牛五花", price: 280, categoryId: "hotpot", groupIds: ["g-spicy", "g-extra"], active: true },
    { id: "p5", name: "牛肉丼飯", subtitle: "經典主食", price: 180, categoryId: "staple", groupIds: ["g-spicy"], active: true },
    { id: "p6", name: "招牌炒麵", subtitle: "鑊氣十足", price: 150, categoryId: "staple", groupIds: ["g-spicy", "g-extra"], active: true },
    { id: "p7", name: "珍珠奶茶", subtitle: "甜度冰塊可調", price: 70, categoryId: "drink", groupIds: ["g-sweet", "g-ice"], active: true },
    { id: "p8", name: "冬瓜茶", subtitle: "古早味", price: 45, categoryId: "drink", groupIds: ["g-sweet", "g-ice"], active: true },
    { id: "p9", name: "滷味拼盤", subtitle: "手工滷製", price: 120, categoryId: "side", groupIds: ["g-extra"], active: true },
    { id: "p10", name: "黃金泡菜", subtitle: "酸甜開胃", price: 60, categoryId: "side", groupIds: [], active: true },
    { id: "p11", name: "豆花", subtitle: "手作甜品", price: 55, categoryId: "dessert", groupIds: [], active: true },
    { id: "p12", name: "手工布丁", subtitle: "每日限量", price: 65, categoryId: "dessert", groupIds: [], active: true },
  ],
  groups: [
    { id: "g-spicy", name: "辣度", required: true, multi: false, options: [{ id: "sp0", name: "不辣", price: 0 }, { id: "sp1", name: "小辣", price: 0 }, { id: "sp2", name: "中辣", price: 0 }, { id: "sp3", name: "大辣", price: 0 }] },
    { id: "g-extra", name: "加料（可複選）", required: false, multi: true, options: [{ id: "ex1", name: "加起司", price: 20 }, { id: "ex2", name: "加肉片", price: 50 }, { id: "ex3", name: "加蛋", price: 15 }, { id: "ex4", name: "加冬粉", price: 20 }] },
    { id: "g-sweet", name: "甜度", required: true, multi: false, options: [{ id: "sw0", name: "無糖", price: 0 }, { id: "sw1", name: "微糖", price: 0 }, { id: "sw2", name: "半糖", price: 0 }, { id: "sw3", name: "全糖", price: 0 }] },
    { id: "g-ice", name: "冰塊", required: true, multi: false, options: [{ id: "ic0", name: "去冰", price: 0 }, { id: "ic1", name: "微冰", price: 0 }, { id: "ic2", name: "正常冰", price: 0 }] },
  ],
  tables: ["A1", "A2", "A3", "B1", "B2"],
  orders: [],
  emailGroups: ["", ""],
  handoverRecords: [],
  employees: [],
  attendanceRecords: [],
  merchantProfile: { businessName: "", contactName: "", phone: "", email: "", address: "", taxId: "" },
  productDisplay: { showImages: true, fontSize: "medium" },
});
