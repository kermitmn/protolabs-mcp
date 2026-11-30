# Choosing a service and material

Rules of thumb to start a recommendation. Always pick from the options
`get_part_options` actually lists; names and availability change.

## Service

| Service | Fits when | Notes |
|---|---|---|
| 3D Printing (`3dp`) | Prototypes, 1-100s of parts, complex/organic shapes, fast turnaround | Only service that takes STL. Processes: SLA (fine detail), SLS / MJF (tough nylon), DMLS (metal), PolyJet / Carbon DLS (elastomers) |
| CNC Machining (`cnc`) | Functional parts in real engineering metals/plastics, tight tolerances, 1-1000s | Needs a solid model (STEP, IGES, SLDPRT, Parasolid...), not STL |
| Injection Molding (`im`) | Production plastic parts, roughly 100+ pieces, lowest unit cost | Pays for a mold up front; worth it as quantity grows |
| Sheet Metal (`sm`) | Brackets, enclosures, panels: bent or cut flat metal | Design must be sheet-metal-friendly (uniform thickness, bends) |

## 3D printing materials (by need)

- **General functional, tough, cheap** - PA 12 (nylon, SLS/MJF). Black or natural.
  Glass-filled or mineral-filled PA 12 for stiffness; PA 11 for more impact resistance.
- **Flexible / rubber-like** - TPU 70-A; true silicone for skin contact or heat.
- **Smooth, detailed look / show models** - SLA resins: ABS-like (gray, black, white),
  clear (PC-like / WaterShed) for transparency; Micro Res for tiny features.
- **High temperature** - Ceramic-like (PerFORM), PC-like high temp (Accura 5530).
- **Metal** - Aluminum AlSi10Mg (light), Stainless 316L / 17-4PH (corrosion, strength),
  Titanium Ti-6Al-4V (strength-to-weight), Inconel 718 / Cobalt Chrome (heat, wear).
- **ESD-safe / flame-retardant** - the ESD and FR resins.
- "Network Only" materials come from Protolabs Network partners; mention that lead time
  and process differ.

Resolution: Normal Res is the default; High/Micro Res cost more and are for fine detail.
Finish: Standard/Natural is cheapest; Black Dye or Vapor Smooth for appearance.
Orientation: "Let Us Decide" unless the person has a reason.

## CNC materials (by need)

- **General purpose metal** - Aluminum 6061 (cheap, machines fast); 7075 for strength.
- **Corrosion / food / medical** - Stainless 304 or 316.
- **Wear, hardness** - steel alloys (4140, etc.), or a coating/anodize on aluminum.
- **Plastic** - Delrin/acetal (low friction), ABS, PC, PEEK (heat, chemical), nylon.
- Finishes: as-milled is cheapest; bead blast or anodize for appearance/protection.

## Cost and lead-time levers

- Quantity: the unit price usually drops as quantity rises; offer one or two price-break
  quantities if the person is flexible.
- Cheaper material or Standard finish is the biggest saver.
- Faster delivery options cost more; the quote shows them per part.
