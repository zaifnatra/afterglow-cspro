# Afterglow

Afterglow turns the color and contrast of a film reference photo into a filter
you can load onto a Camp Snap Pro. It runs locally in your browser.

Choose **Add reference photo** to create a filter automatically. Preview it on
the sample portrait or open a Standard-mode JPEG from your camera to see how
the look transfers. Use **Install on camera** or download the selected slot's
`.flt` file when you're ready.

These are original starting points. Test with the same person at the same
distance in Standard and each custom slot, first without flash and then with
flash. Compare skin color and shadow detail before changing one value at a time.

The visual direction and looks take inspiration from the personal portraits
and everyday documentary work in [Mike Nogami’s archive](https://mikenogami.com/category/portrait/).
The sample photograph was generated for this tool.

## Tune and match a look

Simple mode has Light, Warmth, and Color. Advanced shows all seven exported
settings. Both update the same filter. Browse looks previews original recipes
on the current photo.

For a closer match when you have a before and after, supply an original and a graded copy with the same
crop and dimensions. The fitter downsamples both, tries a fixed sequence of
integer adjustments from several starting recipes, and picks the smallest
sampled RGB error. Use the result as a starting point. The Pro settings can
fit global adjustments, with limited control over effects applied separately
to shadows or highlights. Photos are processed locally.

## Run locally

```sh
python3 -m http.server 8765 --directory public
```

Open http://localhost:8765. The app has no package dependencies, uploads, or
server-side processing.

## Install a filter

| Dial position | Camera filename |
| --- | --- |
| Standard | `std.flt` |
| Vintage 1 | `vtg1.flt` |
| Vintage 2 | `vtg2.flt` |
| Black & White | `bw.flt` |

Plug in the camera, choose a dial position, and click **Install on camera**
in desktop Chrome or Edge. First select the camera drive containing DCIM.
The browser remembers that location and may ask for permission again. Eject
and restart after installing.

If direct installation is unavailable, download the selected slot’s .flt file
and copy it beside DCIM without renaming it. To restore the stock look, move
the corresponding file off the card and restart.

Use a Standard-mode JPEG for preview. Results can vary with exposure, white
balance, and the camera’s JPEG processing. The exported adjustments change
color and tone and cannot restore clipped highlights or remove sensor noise.

- [Official Camp Snap Pro filter instructions](https://www.campsnapphoto.com/pages/filters)
- [MIT license](./LICENSE)
