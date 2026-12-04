# Bhatka Bhatka

An app for getting lost, made in 2026 as a remix of my 2009 work *Bhatka Bhatka*. I am [Prayas Abhinav](https://prayasabhinav.net).

In 2009, *Bhatka Bhatka* was a pair of sandals. GPS, an Arduino and LEDs at the wearer's feet led them away from where they knew, without a screen or a phone. Tenet Technetronics, Bangalore, produced it. It was shown in *Continuum Transfunctioner*, curated by Gitanjali Dang, at exhibit 320, New Delhi. You can see it [in action](https://vimeo.com/8839755), in a [promo](https://vimeo.com/8858606) and in a [rough demo](https://vimeo.com/8548456), and on [prayasabhinav.net/design](https://prayasabhinav.net/design).

Why a phone now: in 2009 Android phones were not commonplace, and now they are. I always wanted this work to travel freely, and now it can.

The 2026 version is a web app for the phone. You point the phone where you want to go. It hides a place about 400 m off that way and leads you to it, and each time you come within 100 m the place slides off to one side, so you keep approaching somewhere that keeps leaving. You can stop at any point and write what is in front of you. At the end, the walk comes back as a line of red arrows on blank paper, in the manner of the Situationists' *The Naked City*, with your notes at the places you wrote them.

Open it on your phone at **[prayasabhinav.github.io/bhatka-bhatka](https://prayasabhinav.github.io/bhatka-bhatka/)**, and add it to your home screen to install it.

![The home screen](docs/home.png) ![The arrow while drifting](docs/drift.png) ![A walk brought back](docs/back.png)

## How it decides

The arrow follows real streets. The app keeps the streets, lanes and paths of one area from OpenStreetMap, and between junctions it only says *go on*. At each junction it takes the way that heads most nearly for the hidden place, tries a way it has not yet taken before one it has, and turns back at a dead end. Away from the streets it knows, it points straight at the place.

Where the place slides to is decided with a small model, `nsmnum.js`, trained on the phone. It reads your own earlier drifts, cut into 25 m steps, and learns to predict your next turn (left, straight or right) from the two before it. The labels are your own next turns, read from your track, so nobody labels anything by hand. It only answers with the chances of each turn, and says nothing until it has seen 20 turns. The decision is plain code in `app.js`: the place slides to the side you are less likely to turn to, or to either side at random when the chances are level or the model has nothing to say. Run `node nsmnum.test.js` to watch it learn a walker who turns right after every two straight steps.

If the phone has no position, the direction you chose swings to one side every few minutes. If it has no compass, it gives turns on a timer or from a die.

## What leaves the phone

One request, and only when you set an area: the app asks OpenStreetMap's Overpass service for that area's streets, sending the centre and the radius. Your position is never sent. No analytics, no third-party scripts, no fonts from elsewhere. Drifts and notes stay in the browser's storage, and the about view has buttons to forget where you have walked and to delete every drift.

## Run it

There is no build step. Serve this folder and open it in a browser:

```
python3 -m http.server 8090
```

A phone only gives a page its compass and position over HTTPS, so to try it on a phone, serve it over HTTPS. After the first load it works offline.

Set the area in the about view: a centre and a radius of up to 10 km. To give your own copy a default area, put an `area.json` beside `index.html`, such as `{ "lat": 28.6562, "lon": 77.2410, "km": 3 }`, and build its streets once:

```
node -e "const s=require('./streets.js'),a=require('./area.json');s.get(a.lat,a.lon,a.km).then(g=>require('fs').writeFileSync('area-streets.json',JSON.stringify(g)))"
```

The app loads `area-streets.json` if it finds one and no area has been set on the phone.

## Files

`index.html`, `style.css` and `app.js` are the app; `nsmnum.js` the model and `nsmnum.test.js` its test; `streets.js` the street data; `sw.js` and `manifest.webmanifest` make it installable and offline; `icons/` and `fonts/`.

## Credits and licences

Code: MIT, © 2026 [Prayas Abhinav](https://prayasabhinav.net). Street data © OpenStreetMap contributors, under the Open Database Licence. Fonts: Fraunces and IBM Plex, under the SIL Open Font Licence (`fonts/`).
