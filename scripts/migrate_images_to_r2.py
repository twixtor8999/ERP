import base64
import concurrent.futures
import os
import re
import urllib.request

import boto3
import psycopg

DB_URL = os.environ["DATABASE_URL"]
S3_ENDPOINT = os.environ["S3_ENDPOINT_URL"]
S3_BUCKET = os.environ["S3_BUCKET_NAME"]
S3_KEY = os.environ["S3_ACCESS_KEY_ID"]
S3_SECRET = os.environ["S3_SECRET_ACCESS_KEY"]
PUBLIC_BASE = os.environ["R2_PUBLIC_URL"].rstrip("/")

s3 = boto3.client(
    "s3",
    endpoint_url=S3_ENDPOINT,
    aws_access_key_id=S3_KEY,
    aws_secret_access_key=S3_SECRET,
    region_name="auto",
)

DATA_URI_RE = re.compile(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", re.DOTALL)


def upload_one(table: str, row_id: str, data_uri: str) -> tuple[str, str, str]:
    m = DATA_URI_RE.match(data_uri.strip())
    if not m:
        raise ValueError(f"Unsupported data URI for {table}/{row_id}")
    mime = m.group(1).lower()
    raw_bytes = base64.b64decode(m.group(2))
    ext = mime.split("/")[-1].replace("jpeg", "jpg")
    key = f"{table}/{row_id}.{ext}"

    s3.put_object(
        Bucket=S3_BUCKET,
        Key=key,
        Body=raw_bytes,
        ContentType=mime,
        CacheControl="public, max-age=31536000",
    )
    return table, row_id, f"{PUBLIC_BASE}/{key}"


def main() -> None:
    conn = psycopg.connect(DB_URL, connect_timeout=15)
    cur = conn.cursor()

    cur.execute(
        "SELECT id, image_url FROM product_categories WHERE image_url LIKE 'data:image/%'"
    )
    cat_rows = cur.fetchall()

    cur.execute(
        "SELECT id, image_url FROM products WHERE image_url LIKE 'data:image/%'"
    )
    prod_rows = cur.fetchall()

    print(f"Found {len(cat_rows)} category images and {len(prod_rows)} product images to migrate.")

    tasks: list[tuple[str, str, str]] = []
    for cid, uri in cat_rows:
        tasks.append(("categories", cid, uri))
    for pid, uri in prod_rows:
        tasks.append(("products", pid, uri))

    if not tasks:
        print("Nothing to migrate!")
        conn.close()
        return

    # Test upload + public read on first item before batching
    t0, id0, url0 = upload_one(*tasks[0])
    req = urllib.request.Request(url0, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=15) as r:
        if r.status != 200:
            raise RuntimeError(f"Public R2 verification failed with status {r.status} for {url0}")
    print(f"Verified public R2 URL works: {url0}")

    updates: list[tuple[str, str, str]] = [(t0, id0, url0)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futs = [pool.submit(upload_one, t, rid, uri) for t, rid, uri in tasks[1:]]
        for idx, fut in enumerate(concurrent.futures.as_completed(futs), start=2):
            updates.append(fut.result())
            if idx % 50 == 0:
                print(f"Uploaded {idx}/{len(tasks)} images...")

    cat_updates = [(url, rid) for tbl, rid, url in updates if tbl == "categories"]
    prod_updates = [(url, rid) for tbl, rid, url in updates if tbl == "products"]

    if cat_updates:
        cur.executemany("UPDATE product_categories SET image_url = %s WHERE id = %s", cat_updates)
    if prod_updates:
        cur.executemany("UPDATE products SET image_url = %s WHERE id = %s", prod_updates)

    conn.commit()
    conn.close()
    print(f"Successfully migrated {len(cat_updates)} categories and {len(prod_updates)} products to R2!")


if __name__ == "__main__":
    main()
