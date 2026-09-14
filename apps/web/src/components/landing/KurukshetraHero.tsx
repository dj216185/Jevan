export function KurukshetraHero(): JSX.Element {
  return (
    <figure className="kurukshetra" aria-labelledby="kurukshetra-caption">
      <svg viewBox="0 0 760 690" role="img" aria-label="Krishna and Arjuna travelling by chariot at dawn">
        <defs>
          <radialGradient id="sun" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#fff6d5" stopOpacity=".96" />
            <stop offset=".38" stopColor="#ffc163" stopOpacity=".72" />
            <stop offset="1" stopColor="#e66d19" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#9d370d" />
            <stop offset=".52" stopColor="#dc681c" />
            <stop offset="1" stopColor="#f0a64e" />
          </linearGradient>
          <linearGradient id="ground" x1="0" y1="0" x2="1" y2="0">
            <stop stopColor="#41180c" />
            <stop offset=".55" stopColor="#70230d" />
            <stop offset="1" stopColor="#a53c10" />
          </linearGradient>
          <filter id="soft"><feGaussianBlur stdDeviation="12" /></filter>
        </defs>

        <rect width="760" height="690" rx="38" fill="url(#sky)" />
        <circle className="hero-sun" cx="538" cy="182" r="175" fill="url(#sun)" />
        <circle cx="538" cy="182" r="72" fill="#ffe6a3" opacity=".9" />

        <g className="hero-clouds" fill="none" stroke="#fff2d0" strokeLinecap="round" opacity=".28">
          <path d="M43 146C152 92 252 101 334 139" strokeWidth="2" />
          <path d="M76 174C174 133 267 139 347 167" strokeWidth="1.2" />
          <path d="M420 95c77-32 160-28 244 13" strokeWidth="1.5" />
        </g>

        <g opacity=".2" fill="#fff5df">
          <path d="m60 402 24-68 25 68zM128 403l18-51 18 51zM616 402l22-62 23 62zM674 403l15-44 17 44z" />
          <path d="M0 420c120-34 203-23 292-3 117 26 224 13 468-20v117H0z" />
        </g>

        <g className="hero-banner">
          <path d="M370 112v269" stroke="#fff8e9" strokeWidth="5" strokeLinecap="round" />
          <path d="M371 123c44 8 67 28 104 10-7 37-28 53-104 36z" fill="#fff8e9" />
          <path d="M388 137c20 6 34 9 54 7" stroke="#d76418" strokeWidth="3" strokeLinecap="round" opacity=".8" />
        </g>

        <g className="hero-figures" fill="#fff9ec">
          <g className="figure-krishna">
            <circle cx="348" cy="266" r="24" />
            <path d="M329 252c-1-20 8-33 24-46 3 17 1 30-5 39 13-11 23-13 34-11-6 17-17 26-32 29z" />
            <path d="M323 294c15-25 44-26 61 0l17 105h-91z" />
            <path d="m326 310-72 80 12 10 83-66z" />
            <path d="m378 307 71 74-10 12-82-58z" />
          </g>
          <g className="figure-arjuna">
            <circle cx="447" cy="286" r="22" />
            <path d="M424 313c13-24 40-25 57-2l22 91h-99z" />
            <path d="m465 323 38-60 8 6-27 69z" />
            <path d="M508 255c20 18 27 45 21 75" fill="none" stroke="#fff9ec" strokeWidth="6" strokeLinecap="round" />
            <path d="m421 324-43 43 9 9 52-34z" />
          </g>
        </g>

        <g className="hero-reins" fill="none" stroke="#fff8e9" strokeWidth="3" strokeLinecap="round">
          <path d="M261 392c-46-64-100-59-160-30" />
          <path d="M270 401c-54-41-111-26-169-4" />
        </g>

        <g className="hero-horses" fill="#fff8e9">
          <path d="M93 358c29-20 60-14 76 16l32 69-22 7-33-55-18 56-22-4 11-69-35 29-14-15z" />
          <path d="M166 345c31-18 63-8 76 24l26 76-23 5-29-60-23 57-22-7 17-72-39 28-12-17z" opacity=".9" />
          <path d="M89 356c-9-25-4-45 14-57 3 15 10 24 22 30-2 19-13 31-36 27z" />
          <path d="M165 344c-5-26 3-44 22-54 0 16 6 26 17 34-5 18-18 27-39 20z" opacity=".9" />
        </g>

        <g className="hero-chariot">
          <path d="M244 397h276l-38 101H279z" fill="#fff8e9" />
          <path d="M268 413h226" stroke="#d46017" strokeWidth="6" opacity=".65" />
          <circle className="hero-wheel" cx="316" cy="510" r="75" fill="#6d250f" stroke="#fff8e9" strokeWidth="12" />
          <circle cx="316" cy="510" r="15" fill="#fff8e9" />
          <g className="hero-spokes" stroke="#fff8e9" strokeWidth="5">
            <path d="M316 440v140M246 510h140M266 460l100 100M266 560l100-100" />
          </g>
          <circle className="hero-wheel" cx="469" cy="510" r="58" fill="#6d250f" stroke="#fff8e9" strokeWidth="10" opacity=".93" />
          <circle cx="469" cy="510" r="12" fill="#fff8e9" />
          <g stroke="#fff8e9" strokeWidth="4">
            <path d="M469 456v108M415 510h108M431 472l76 76M431 548l76-76" />
          </g>
        </g>

        <path d="M0 535c152-32 283-10 411 5 118 14 229 3 349-22v172H0z" fill="url(#ground)" />
        <g className="hero-dust" fill="#ffd493" filter="url(#soft)" opacity=".4">
          <ellipse cx="212" cy="548" rx="117" ry="25" />
          <ellipse cx="457" cy="566" rx="155" ry="31" />
        </g>
        <path d="M0 590c165-32 303 12 444 13 112 1 204-18 316-39" fill="none" stroke="#f4a04a" strokeWidth="2" opacity=".42" />

        <g className="hero-stars" fill="#fff8e9">
          <circle cx="95" cy="102" r="2" /><circle cx="180" cy="226" r="1.5" /><circle cx="652" cy="248" r="2" />
          <circle cx="690" cy="125" r="1.5" /><circle cx="571" cy="76" r="1" />
        </g>
      </svg>
      <figcaption id="kurukshetra-caption">
        <span>Kurukshetra · before the first word</span>
        <span>Move slowly to see the scene breathe</span>
      </figcaption>
    </figure>
  );
}
