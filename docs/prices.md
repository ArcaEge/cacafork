# LCSC's prices

A parts list often names its parts by LCSC's numbers and has no prices. caca finds those parts, asks LCSC what they cost and shows what they come to above the table. Rows with a cost in the file keep it and aren't looked up.

## Which parts

`site/src/lcsc.js` takes a link to a part on lcsc.com, "LCSC: C96446" in any cell, or a bare number. Capacitors are named C and a number too, so a bare number counts by its column: any in one named after LCSC or JLCPCB, four digits or more in one for a supplier's part numbers, and five or more in another if most of that column is like that. A column of references never counts, nor does a row whose supplier is someone else.

How many is the quantity column, or how many references the row has.

## What the total is

LCSC sells most parts from a smallest order up, in steps, and for less apiece the more there are. The first amount is for an order that follows those rules. The second is only the quantities listed, at the same prices. Both are in US dollars, before shipping and tax. Parts with no price are counted and named.

Each part has its price for one and what its row costs to order beside it, which add up to the total. When a part is in several rows, the first has the cost and the others say which row that is. None of it is copied with the table.

A row is marked "Out of stock" when LCSC has none of its part, or "Only 30 left" when it has fewer than the order needs. The line above says how many parts that is. They stay in the total. Rows with a cost in the file aren't looked up, so they aren't marked.

## Where the prices come from

LCSC doesn't let other sites' pages ask it, so the page asks caca's own server for `GET /lcsc?parts=C96446,C14663`, and that asks LCSC. A static host has no server, and the page says so there.

The server reads the same address that LCSC's own product pages do, `wmsc.lcsc.com/ftps/wm/product/detail`. It isn't documented and could change. Of the answer, only the prices, the smallest order, its steps and how many are in stock are used. LCSC has an [API for customers](https://www.lcsc.com/docs/index.html), but its terms don't allow showing what it gives to anyone else, so a site for everyone can't use it.

**Only part numbers are sent.** Not the file, its name, the quantities or who is asking. The server keeps prices and stock in memory for an hour, and the page for as long as it is open.

**LCSC is asked for little.** Each part once an hour, 4 at a time, 200 a minute for everyone and 120 for one visitor. The page waits when that is reached.

**No means no.** When LCSC refuses, redirects or answers with a page instead of data, nothing more is asked for 10 minutes. The server says that it is `caca-price-lookup` and doesn't try another way.

`LCSC=off` turns all of it off.
