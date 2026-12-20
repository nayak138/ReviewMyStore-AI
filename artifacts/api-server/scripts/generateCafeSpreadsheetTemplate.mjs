import ExcelJS from "exceljs";
import { resolve } from "node:path";

const output = resolve(
  process.cwd(),
  "../reviewmystore/public/downloads/5-STAR-AI-Menu-Template.xlsx",
);
const headers = [
  "Category",
  "Dish Name",
  "Price",
  "Variant",
  "Diet",
  "Description",
  "Course Role",
  "Allergens",
  "Badge",
  "Custom Badge",
  "Minimum People",
  "Maximum People",
  "Serving Note",
  "Diet Confirmed",
  "Serving Confirmed",
  "Available",
  "Variant Minimum People",
  "Variant Maximum People",
  "Variant Serving Note",
  "Variant Serving Confirmed",
];

const workbook = new ExcelJS.Workbook();
workbook.creator = "5-STAR.AI";
workbook.subject = "Cafe and restaurant menu import template";
workbook.title = "5-STAR.AI Menu Import Template";
workbook.created = new Date("2026-12-20T00:00:00.000Z");

const menu = workbook.addWorksheet("Menu Import", {
  views: [{ state: "frozen", ySplit: 1 }],
});
menu.columns = headers.map((header) => ({
  header,
  key: header,
  width: Math.max(18, header.length + 3),
}));
menu.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
menu.getRow(1).height = 32;
menu.getRow(1).eachCell((cell) => {
  cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF36564E" } };
  cell.alignment = { vertical: "middle", wrapText: true };
});

const exampleRows = [
  {
    Category: "Starters", "Dish Name": "Sample Paneer Tikka", Price: 280, Variant: "Regular",
    Diet: "Veg", Description: "Chargrilled paneer with herbs.", "Course Role": "STARTER",
    Allergens: "Milk", Badge: "Staff pick", "Custom Badge": "House favorite",
    "Minimum People": 2, "Maximum People": 4, "Serving Note": "Six pieces",
    "Diet Confirmed": "No", "Serving Confirmed": "No", Available: "Yes",
    "Variant Minimum People": 2, "Variant Maximum People": 3,
    "Variant Serving Note": "Regular portion", "Variant Serving Confirmed": "No",
  },
  {
    Category: "Starters", "Dish Name": "Sample Paneer Tikka", Price: 420, Variant: "Sharing",
    Diet: "Veg", Description: "Chargrilled paneer with herbs.", "Course Role": "STARTER",
    Allergens: "Milk", Badge: "Staff pick", "Custom Badge": "House favorite",
    "Minimum People": 2, "Maximum People": 4, "Serving Note": "Six pieces",
    "Diet Confirmed": "No", "Serving Confirmed": "No", Available: "Yes",
    "Variant Minimum People": 3, "Variant Maximum People": 5,
    "Variant Serving Note": "Larger sharing portion", "Variant Serving Confirmed": "No",
  },
  {
    Category: "Mains", "Dish Name": "Sample Pepper Chicken", Price: 360, Variant: "Regular",
    Diet: "Non-Veg", Description: "Pepper chicken with steamed rice.", "Course Role": "MAIN",
    Allergens: "", Badge: "", "Custom Badge": "", "Minimum People": "",
    "Maximum People": "", "Serving Note": "", "Diet Confirmed": "No",
    "Serving Confirmed": "No", Available: "Yes", "Variant Minimum People": "",
    "Variant Maximum People": "", "Variant Serving Note": "", "Variant Serving Confirmed": "No",
  },
  {
    Category: "Drinks", "Dish Name": "Sample Filter Coffee", Price: 85, Variant: "Cup",
    Diet: "", Description: "Freshly brewed filter coffee.", "Course Role": "BEVERAGE",
    Allergens: "Milk", Badge: "", "Custom Badge": "", "Minimum People": "",
    "Maximum People": "", "Serving Note": "", "Diet Confirmed": "No",
    "Serving Confirmed": "No", Available: "Yes", "Variant Minimum People": "",
    "Variant Maximum People": "", "Variant Serving Note": "", "Variant Serving Confirmed": "No",
  },
];
for (const row of exampleRows) menu.addRow(headers.map((header) => row[header] ?? ""));
menu.eachRow((row, rowNumber) => {
  row.alignment = { vertical: "top", wrapText: true };
  if (rowNumber > 1 && rowNumber % 2 === 0) {
    row.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F7F1" } };
    });
  }
});
for (const column of ["Diet"]) {
  const index = headers.indexOf(column) + 1;
  menu.getColumn(index).eachCell((cell, rowNumber) => {
    if (rowNumber > 1) cell.dataValidation = { type: "list", formulae: ['"Veg,Non-Veg,Egg"'], allowBlank: true };
  });
}
for (const column of ["Course Role"]) {
  const index = headers.indexOf(column) + 1;
  menu.getColumn(index).eachCell((cell, rowNumber) => {
    if (rowNumber > 1) cell.dataValidation = { type: "list", formulae: ['"STARTER,MAIN,SIDE,BEVERAGE,DESSERT"'], allowBlank: true };
  });
}
for (const column of ["Diet Confirmed", "Serving Confirmed", "Available", "Variant Serving Confirmed"]) {
  const index = headers.indexOf(column) + 1;
  menu.getColumn(index).eachCell((cell, rowNumber) => {
    if (rowNumber > 1) cell.dataValidation = { type: "list", formulae: ['"Yes,No"'], allowBlank: true };
  });
}

const guide = workbook.addWorksheet("Instructions");
guide.columns = [{ width: 29 }, { width: 96 }];
guide.addRow(["5-STAR.AI menu import template", "Instructions"]);
guide.addRow(["Required columns", "Category, Dish Name, and Price must be present and filled for every row."]);
guide.addRow(["Price", "Enter a positive INR amount, for example 280 or 280.50. Do not include formulas."]);
guide.addRow(["Variants", "Use one row per price option. Repeat Category and Dish Name exactly for each variant; each repeated row needs a distinct Variant label."]);
guide.addRow(["Diet", "Use Veg, Non-Veg, or Egg. Blank means unknown/not supplied, not allergen-free or diet-confirmed."]);
guide.addRow(["Course Role", "Use STARTER, MAIN, SIDE, BEVERAGE, or DESSERT."]);
guide.addRow(["Allergens", "Separate listed allergens with commas, for example Milk, Wheat. Blank means no allergen data was supplied; it does not mean allergen-free."]);
guide.addRow(["Badge fields", "Badge is the regular light-gold label. Custom Badge is the optional blue label. Each can contain up to 40 characters."]);
guide.addRow(["Serving ranges", "If either people value is entered, enter both whole numbers from 1 to 50 and keep Minimum People no greater than Maximum People. Variant serving columns override dish serving values when supplied."]);
guide.addRow(["Yes / No fields", "Enter Yes or No for confirmation and availability columns. Blank optional cells are treated as not supplied."]);
guide.addRow(["Confirmation safety", "Diet Confirmed, Serving Confirmed, and Variant Serving Confirmed are source claims shown for review only. They never set staff verification. An authorized staff member must verify facts in the dish editor."]);
guide.addRow(["MERGE behavior", "For matched dishes, blank optional cells preserve existing metadata. For new dishes, blank optional values use safe defaults (available by default; no badges, allergens, diet, role, or serving facts). Use the dish editor to explicitly clear existing metadata."]);
guide.addRow(["Draft only", "Spreadsheet import changes the private draft only. It never publishes the menu. Review the draft and publish separately."]);
guide.addRow(["Supported inputs", "Public Google Sheets links, .xlsx, and .csv. The importer reads plain values only; formulas/macros are not executed."]);
guide.addRow(["Example data", "All sample dish names and values in the Menu Import sheet are fictional examples. Replace them with verified restaurant data before importing."]);
guide.getRow(1).font = { bold: true, size: 15, color: { argb: "FF36564E" } };
guide.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F0E6" } };
guide.eachRow((row, rowNumber) => {
  row.alignment = { vertical: "top", wrapText: true };
  if (rowNumber > 1) row.height = 34;
});

await workbook.xlsx.writeFile(output);
console.log(`Wrote ${output}`);
