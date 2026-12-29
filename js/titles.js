/**
 * Thai Level-Based Title / Epithet Generator (js/titles.js)
 * Generates 250+ unique Thai school-fighter titles scaled by level/tier.
 */

const TIER_1_PREFIX = ["เด็กหัดสู้", "น้องใหม่", "นักเรียน", "มือสมัครเล่น", "เด็กหลังห้อง", "ผู้ฝึกหัด", "เด็กเวร", "นักล่าฝัน", "วัยรุ่น", "ผู้กล้า"];
const TIER_1_SUFFIX = ["สายลุย", "ใจสู้", "ขาสั้น", "หมัดเบา", "ห้องคิง", "หน้าเสาธง", "โรงอาหาร", "สายบู๊", "สายเรียน", "เท้าไว"];

const TIER_2_PREFIX = ["นักสู้", "หัวหน้า", "รุ่นพี่", "จอมลุย", "ดาวเด่น", "นักรบ", "ผู้คุม", "ม้ามืด", "เสือ", "หมาป่า"];
const TIER_2_SUFFIX = ["ประจำชั้น", "สนามบาส", "ทางเดิน", "สายฟ้า", "หมัดหนัก", "เท้าไฟ", "ใจเพชร", "แห่งตึกเรียน", "สายเลือดนักสู้", "ผู้ไม่แพ้"];

const TIER_3_PREFIX = ["ราชา", "ราชินี", "จอมยุทธ์", "ปรมาจารย์", "เทพอสูร", "ผู้พิชิต", "ตำนาน", "จักรพรรดิ", "มังกร", "พยัคฆ์"];
const TIER_3_SUFFIX = ["แห่งโรงเรียนเดียว", "ไร้พ่าย", "สายฟ้าฟาด", "เหนือเมฆ", "สยบทุกห้อง", "ผู้ครองสนาม", "เจ้าแห่งสี่ทิศ", "ผู้ไม่เคยล้ม", "แสงสุดท้าย", "เหนือกาลเวลา"];

export function getAllTitlesCount() {
  return (
    TIER_1_PREFIX.length * TIER_1_SUFFIX.length +
    TIER_2_PREFIX.length * TIER_2_SUFFIX.length +
    TIER_3_PREFIX.length * TIER_3_SUFFIX.length
  );
}

export function getTitleForLevel(level = 1, seed = 0) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  let pre, suf;
  if (lv <= 5) {
    pre = TIER_1_PREFIX;
    suf = TIER_1_SUFFIX;
  } else if (lv <= 15) {
    pre = TIER_2_PREFIX;
    suf = TIER_2_SUFFIX;
  } else {
    pre = TIER_3_PREFIX;
    suf = TIER_3_SUFFIX;
  }
  const s = Math.abs(Math.floor(Number(seed) || 0));
  const p = pre[s % pre.length];
  const sf = suf[Math.floor(s / pre.length) % suf.length];
  return `${p}${sf}`;
}
