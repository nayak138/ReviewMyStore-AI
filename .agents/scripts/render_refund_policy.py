from pathlib import Path

import fitz


source = Path("attached_assets/website_refundPolicy_343115_1791015433958.pdf")
output_dir = Path(".agents/outputs")
output_dir.mkdir(parents=True, exist_ok=True)

document = fitz.open(source)
print(f"Pages: {document.page_count}")
print(f"Metadata: {document.metadata}")

for page_number, page in enumerate(document, start=1):
    print(f"\n--- Page {page_number} text ---\n{page.get_text()}")
    image_path = output_dir / f"refund-policy-page-{page_number}.png"
    page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False).save(image_path)
    print(f"Rendered: {image_path}")