# Afterglow

A small, open-source filter studio for the Camp Snap Pro. Choose Window Light,
Direct Flash, or B&W, then adjust strength and warmth. Preview with a local JPEG
and export to any of the camera’s four filter positions.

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
