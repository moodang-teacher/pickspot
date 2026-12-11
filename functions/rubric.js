export const portfolioNames = {
  portfolio: "포트폴리오전시회",
  graduation: "졸업전시회",
};

export const portfolioStates = {
  draft: "준비 중",
  scheduled: "평가 시작 예정",
  open: "평가 중",
  closed: "평가 마감",
  finalized: "결과 확정",
};

export const criteria = [
  { id: "preparation", label: "준비성 및 구성", description: "작품 준비, 포트폴리오 구성과 전시 상태", weight: 20 },
  { id: "aesthetics", label: "심미성", description: "색상, 이미지, 글자와 레이아웃의 조화", weight: 30 },
  { id: "creativity", label: "창의성", description: "아이디어의 독창성과 차별화된 표현", weight: 20 },
  { id: "completion", label: "완성도", description: "작품의 정교함, 기술 활용과 완성 수준", weight: 30 },
];

export const levels = [
  { value: 5, label: "매우 우수" },
  { value: 4, label: "우수" },
  { value: 3, label: "보통" },
  { value: 2, label: "미흡" },
  { value: 1, label: "매우 미흡" },
];

export function isPortfolioImage(path) {
  const prefix = "assets/works/";
  if (typeof path !== "string" || !path.startsWith(prefix) || /[?#]/u.test(path)) return false;
  try {
    const parts = path.slice(prefix.length).split("/").map(decodeURIComponent);
    return parts.every(part => part && part !== "." && part !== ".." && !/[\\/\u0000-\u001f]/u.test(part)) &&
      /\.(?:jpe?g|png|webp|avif|gif)$/iu.test(parts.at(-1));
  } catch {
    return false;
  }
}
