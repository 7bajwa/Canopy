# What's new in v0.50

> **Significant changes.** This version changes the core engine: the noise is new (real 3D noise), cutouts can
> keep their real sizes, Whole plant curves and placement curves now run from the first point to the last, and some
> settings were renamed or moved. Plants from v0.49 and earlier are brought up to
> date when they open and should keep their look, but check them before you save over them. Every saved file now
> records the Canopy version that made it, and Canopy says so when you open a file from another version.

Tick each item when it works on the PC and the tablet.

## Files and versions

- [ ] Saved files carry the Canopy version (`"canopy": "0.50.0"`); opening a file from another version shows a note.
- [ ] Welcome window, README and docs say that new versions can change or break older plants.
- [ ] `Run-Canopy.bat` runs Canopy from the source folder without a build.

## Import and new plants

- [ ] **Import** (Ctrl+I) takes everything: .canopy plants and node files, cutouts (.json), OBJ, FBX, GLB, glTF.
  - A mesh becomes a Mesh node; cutouts become a new material, opened in the cutout editor.
  - A plant or node file joins the open plant with its materials; into an empty scene a plant opens.
- [ ] A new plant starts with a green **canopy_mat** material, which new nodes use.

## Windows

- [ ] Materials, Settings, Cutout editor, Texture Pack, Atlas Bake, Export and titled popups have a ✕; the big Done buttons are gone.
- [ ] Materials, Cutout editor and Settings stay open when you click elsewhere; Materials and the Cutout editor work side by side.
- [ ] ⧉ pops Materials, Cutout editor or Settings out into a window of its own (another monitor); ⧉ again puts it back.
- [ ] Navigation icons never hang off the screen.
- [ ] The Help button is a list: Help, Welcome page, GitHub Page, Report a bug, Feature request, Request a plant.
  - The last three open a GitHub issue form with the version and platform filled in.

## Shortcuts and navigation

- [ ] Shortcuts tab: Mouse navigation on top (Canopy, Blender, Maya, 3ds Max); each group folds.
- [ ] New keys: New Ctrl+N, Import Ctrl+I, Mute M, Ungroup Alt+G, Select all A, layouts Ctrl+1–4, Wind Shift+W,
  Scale figure Shift+S, Full view Shift+Tab, Transform Tab, Draw \`, Library Shift+L, Quick render Ctrl+R,
  windows on Shift + a letter (Materials Shift+M, Cutouts Shift+C, …), Help F1.
- [ ] Full view (Shift+Tab) hides every bar and panel; again brings them back.

## Placement

- [ ] **Children on the last iteration only** (Placement, with Iterations 2 or more).
- [ ] **On parent surface** is on (also in the library plants).

## Modifiers

- [ ] New spline modifier **Remove**: takes away a share of the lines (Remove %) and everything on them; add a curve to pick which ones, first to last.
- [ ] New urchins start with Height 0 and Start 70%.

- [ ] Spline modifier **Radial** is now **Bend**; **Bend over: Line** turns the whole line by Angle, whatever its length (older files keep a set Bend length).
- [ ] **Avoid intersections** is now **Avoid**.
- [ ] Mesh **Noise** is an ordinary modifier (off, move, remove) and is real 3D noise, not lines.
- [ ] **Crumple**: Corner folds, Fold size (small creases), and Where (everywhere, edges, tip, base, patches).

## Leaves and cutouts

- [ ] **Spread** is a curve: rising follows the order of the cutouts from base to tip (default); flat picks at random.
- [ ] **Actual scale** (on): cutouts keep their sizes from the picture next to the largest one, measured by area along each cutout's own axis.
- [ ] Deformation: Angle and Bend are gone (the line does that); files that used them still show them.

## Materials

- [ ] The Color box can hold a **gradient** (along each line or up the plant).

## Values

- [ ] Variation: type any amount in the box under the bar; the bar stretches to fit.

## Curves

- [ ] **Whole plant** curves give each line one value by its place among the first node's lines, first 0 to last 1 (also on the first node itself). Gravity, noise and thickness with a Whole plant curve now work on the first node. Older plants keep their old reading.
- [ ] A thickness curve on Whole plant or along a parent thins each tube as a whole and keeps its taper.
- [ ] A **Count** curve along a parent now reaches 0: where the curve is at 0, nothing is placed.
- [ ] The curve editor opens on the level you last used for that value, and its ✕ closes it.
- [ ] Curves on a Spline placement run from its first point (0) to its last (1), not from Start to End.

## Touch and pen

- [ ] UV editor: two fingers pan and pinch-zoom; one finger moves the box (or pans a cutout leaf). **Reset** puts Tile, Offset and Angle back.
- [ ] While a pen is in use, a finger or palm on a button, value or list does nothing (Settings › Navigation › Pen); hand gestures in the views still work.

## Cutout editor and trims

- [ ] Auto detect is faster and makes lighter meshes: set **Outer points** and **Inner points** per leaf. The middle row runs from the pivot to the tip (Vertical by default, Horizontal or Auto) and with **Follow veins** lands on the leaf's vein. **Find holes** is a checkbox (off by default) with its own Hole points.
- [ ] Moving the pivot or tip of a detected leaf lays its middle points again.
- [ ] The cutout editor updates by itself when the material's opacity map, channel or map settings change.
- [ ] Cutouts sit with their base on the spline's start and their tip on its end; parts before the base or past the tip reach beyond the ends. Files that already have cutouts keep the old fit.
- [ ] Auto detect and Make cutouts run in the background: a picture with no transparency no longer freezes Canopy (it becomes one mesh, with a note).
- [ ] **Add trim**: a rectangle across the picture for stems and bark; shape it with Edit points, straighten it in the Texture Pack.
- [ ] Spline UV tab › **Trims** (Off, Auto, Pick) and **Repeats along** U or V: around the tube fits the trim, along it repeats. Auto gives the trunk the biggest band.

## Texture Pack

- [ ] Packing is tighter (MaxRects; leaves may turn to their tightest box, trims and tubes by quarters).
- [ ] Each piece keeps its place, turn and scale, also while unticked; new pieces go into free space.
- [ ] Undo and Redo buttons (Ctrl+Z, Ctrl+Shift+Z); the layout saves with the plant.
- [ ] Pick several (Shift or Ctrl click, or drag a box on empty space; A picks all); **Pack the picked** packs only those into the free space.
- [ ] X, Y, Rotation, Scale fields, ⟲ 90° ⟳ 90° 0°, **Same density**, **Lock turn** and **Lock scale** (Auto pack keeps them). Texel density shows per piece.
- [ ] Two fingers pan and pinch-zoom the sheet.
- [ ] One **Auto pack** button: packs the picked pieces, or all when none are picked. Packing keeps each piece's scale next to the others and scales them all together; a locked scale is kept when it fits.
- [ ] **Texel density** row: texture size, density preset (1 = 1024 px/m), and Get / Set to copy one piece's density to others, in px per metre on the plant.
- [ ] **Transform** locks for place, turn and scale; **Edit 2D** and **Edit 3D** buttons for each cutout.
- [ ] Packed textures stay inside the plant file; nothing asks where to save them. Packing again updates the same packed material, and its layout is kept to change and pack again.
- [ ] **Replace the originals** switches everything over to the packed material and removes the originals from the list.
- [ ] Export sizes always list every preset (256 to 8192), or Custom. Every map except opacity can be dilated, on by default.
- [ ] The packed material lands in the materials list with its maps on the tablet too (kept inside the plant file).

## Materials

- [ ] **Displacement** slot, with Mid level; a mesh's Displacement modifier can read it (**From: Material**). The Displacement modifier with its own texture works again.
- [ ] **⚙ Map settings** on each filled slot: color (hue, saturation, levels…), gray maps (levels, invert…), normal (strength, flip green, bump map, detail from color, edge, roundness) and displacement (levels, clamp, blur). Nothing is drawn into the picture until **Apply**; the view, Texture Pack and exports use them.
- [ ] **Maps…** loads several pictures at once and puts each in its slot by its name (_Albedo, _Nrm, _Rough…; Bump fills Normal, Gloss fills Roughness inverted). The names are in Settings › System › Texture names.
- [ ] PC app: picking one picture fills the empty slots from the other maps beside it in its folder.
- [ ] Picking several pictures in any slot puts each in its slot by its name, even with a size or extra word after it (rocks_nor_gl_4k, Leaf_01_4K_BaseColor, T_Leaf_D). Specular goes to Gloss.
- [ ] A separate opacity picture without alpha reads its red channel. Channel and normal Strength moved into each map's ⚙ settings (old files keep their strength).
- [ ] Normal settings: **Large, Medium and Small detail** from the color picture; **Edge** and **Puffiness** (was Roundness) take the shape from the Opacity map; the edge rim's shape has its own curve. Flip green turns Puffiness the other way.
- [ ] **Paint** (the button next to Color, and in every map's ⚙): a painter to make or tweak a picture. Brush, eraser, fill, gradient, eyedropper with pen pressure; editable curve shapes (ellipse, box, freehand, pen, leaf) with fill and outline; box, round and lasso selections; layers with opacity and blend; per-layer remove lighting and color tweaks; undo and redo.

## File

- [ ] **Clean up** (toolbar, File): removes unused materials, turned-off nodes, unticked pack pieces and unused pictures.
- [ ] Saved files carry only the pictures the plant uses.
- [ ] Export › **Export textures**: tick the pictures to write, or only the picked nodes' pictures. They go to the textures folder on PC, Documents/Canopy/textures on the tablet, or a zip on the web.
- [ ] Settings › System › Folders: pick the project folder and a textures folder on PC.

## Scene

- [ ] Settings › View › Scene: environment (Sunny by default, Studio, Overcast, None), show it behind the plant, turn it, tone mapping (Neutral, AgX, ACES), sun strength and color, sky light, shadow detail.

- [ ] Render background **Scene** (the default) puts the 3D view's environment behind the render.
- [ ] The ground grid stays sharp at any ground size, with brighter 1 m lines. The shadow behind the plant is off by default.
- [ ] New plants start with 3 LODs; older plants keep their 4. After a Cards bake the LOD menu shows the cards as the last LOD.

## Stats

- [ ] Anonymous usage counts go to canopy.goatcounter.com (off until ticked in the first-run window or Settings › System › Privacy); none from the dev server.
