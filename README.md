# Afterglow

A small, open-source filter studio for the Camp Snap Pro. Start with Everyday
(Vintage 1), After Hours (Vintage 2), B&W or Neutral. Tune brightness, contrast,
saturation, hue and RGB gains. Compare with a local portrait. Each preset keeps
its edits until reload. Import a seven-field CS Pro .flt file to refine it after
shooting. Double-click a slider to restore its preset value.

These are original starting points. Test with the same person at the same
distance in Standard and each custom slot, first without flash and then with
flash. Compare skin color and shadow detail before changing one value at a time.

The visual direction and looks take inspiration from the personal portraits
and everyday documentary work in [Mike Nogami’s archive](https://mikenogami.com/category/portrait/).
The sample photograph was generated for this tool.

## Run locally

```sh
python3 -m http.server 8765 --directory public
```

Open http://localhost:8765. The app has no package dependencies, uploads, or
server-side processing. Vercel serves the static files in `public/`.

## Install a filter

| Dial position | Camera filename |
| --- | --- |
| Standard | `std.flt` |
| Vintage 1 | `vtg1.flt` |
| Vintage 2 | `vtg2.flt` |
| Black & White | `bw.flt` |

Click **Save filter**, choose a dial position, and download its file. Copy the
file with its exact lowercase name to the camera drive beside the `DCIM` folder.
In browsers with a writable directory picker you can select **Save to SD card**.
Eject and restart the camera, then turn its dial to the selected position. Move
the corresponding file off the card and restart to restore the stock look.

Use a Standard-mode JPEG for preview. Results can vary with exposure, white
balance, and the camera’s JPEG processing. The exported adjustments change
color and tone and cannot restore clipped highlights or remove sensor noise.

- [Official Camp Snap Pro filter instructions](https://www.campsnapphoto.com/pages/filters)
- [MIT license](./LICENSE)
