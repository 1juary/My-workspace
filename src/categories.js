export const STANDARD_CATEGORIES = [
  ["C01", "项目记录", 1, true, "项目级会议纪要、综合追踪与常规事项"],
  ["C02", "备料", 2, true, "BOM、NRE、关键物料/模组寻源与交期追踪"],
  ["C03", "设计DFM", 3, true, "结构、硬件、光学、接口等可制造性设计与评审"],
  ["C04", "设计变更", 4, true, "ECN、原理图/PCB/结构/器件选型变更"],
  ["C05", "制程", 5, true, "SMT、组装、测试等常规制造制程事项"],
  ["C06", "制程变更", 6, true, "产线工艺路线、组装流程或制程参数变更"],
  ["C07", "DOE", 7, true, "实验设计、参数验证与技术攻关测试"],
  ["C08", "可靠性", 8, true, "高低温、老化、跌落、寿命等可靠性与环境测试"],
  ["C09", "产前准备", 9, true, "试产前物料齐套、SOP、产线排期与导入准备"],
  ["C10", "工艺", 10, true, "点胶、AA、焊接、装配等专项工艺开发与优化"],
  ["C11", "品质", 11, true, "IQC/IPQC/OQC、来料检、不良分析与质量管控"],
  ["C12", "设备", 12, true, "生产设备、自动化机台与测试仪器导入/调试"],
  ["C13", "治具", 13, true, "AA治具、测试治具、组装夹具设计与验收"],
  ["C14", "生产过程", 14, true, "试产/量产现场异常、良率追踪与产线问题处理"],
  ["C15", "出货", 15, true, "包装、OBA、物流发运与客户交付验收"],
  ["C16", "规格", 16, true, "产品规格书(ERS)、二代预研、需求冻结与技术标准"]
].map(([Category_ID, Category_Name, Sort_Order, Active, Notes]) =>
  ({ Category_ID, Category_Name, Sort_Order, Active, Notes }));

export function getActiveCategories(data) {
  return (data.Category_Master?.length ? data.Category_Master : STANDARD_CATEGORIES)
    .filter(row => row.Active === true).sort((a, b) => a.Sort_Order - b.Sort_Order)
    .map(row => row.Category_Name);
}
