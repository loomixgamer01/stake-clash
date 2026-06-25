export const formatINR = (n) => {
  if (n == null || isNaN(n)) return "₹0";
  return "₹" + Number(n).toLocaleString("en-IN");
};

export const RUPEE = "₹";
