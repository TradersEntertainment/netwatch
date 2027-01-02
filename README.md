# NetWatch

**Eklediğin cihaz neden okunamıyor? NetWatch adım adım bakar, takıldığı yeri ve nelere
bakacağını söyler.**

- **Ne işe yarar?** Ağdaki Modbus TCP ve SNMP cihazlarını düzenli kontrol eder, değerlerini okur.
  Cihaz okunamıyorsa sorunun ağda mı, portta mı, protokolde mi yoksa okunan adreste mi olduğunu
  gösterir. Cihaza hiçbir şey yazmaz.
- **Nasıl kurulur?** [Docker Desktop](https://www.docker.com/products/docker-desktop/)'ı kur ve aç,
  bu depoyu indir, içinde şu komutu çalıştır:

  ```
  docker compose up -d --build --wait
  ```

  Sonra http://localhost:8090 adresini aç, kullanıcı adını ve şifreni belirle. Ayrıntısı
  [aşağıda](#windowsta-dene).
- **Denendi mi?** Simülatörlerle denendi. **Gerçek cihazda henüz denenmedi.** Ayrıntısı
  [burada](#neler-denendi).

![Panel: solda cihaz listesi, sağda seçili cihazın kablosu takıldığı adımda kopuk, altında sebep ve bakılacak yerler](docs/panel.png)

*Ekrandaki cihazlar simülatördür, gerçek cihaz değildir. "Örnek" yazan dördünün ayarı bilerek
yanlıştır.*

## Windows'ta dene

1. [Docker Desktop](https://www.docker.com/products/docker-desktop/)'ı kur ve aç. Simülatörler
   için ayrıca bir şey kurma, onlar da Docker'ın içinde açılır.
2. Bu sayfada yeşil **Code** düğmesine, sonra **Download ZIP**'e bas. İnen dosyaya sağ tıkla,
   **Tümünü ayıkla** de. Git kuruluysa `git clone https://github.com/TradersEntertainment/netwatch`
   da olur.
3. İçinde `docker-compose.yml` olan klasörde PowerShell aç, şunu çalıştır. İlk sefer birkaç dakika
   sürer.

   ```
   docker compose up -d --build --wait
   ```

4. http://localhost:8090 adresini aç. İlk açılışta bir kullanıcı adı ve en az 10 karakterlik bir
   şifre belirle, panel bundan sonra onlarla açılır. Dört cihazda **Çalışıyor** görmelisin.

   NetWatch'ı bu bilgisayarda daha önce çalıştırdıysan eski cihazların kalır. Baştan başlamak için
   önce `docker compose down -v` çalıştır, eklediğin cihazlar da silinir.
5. **Cihaz boz:** http://localhost:8081 adresinde solda **Enerji-analizoru**, altta **FAULTS**,
   sonra **Timeout** düğmesine bas.
6. Panele dön. 15 saniye içinde "Port açık ama Modbus cevap vermiyor" yazar, yaklaşık yarım dakika
   sonra durum **Erişilemiyor** olur. Cihaza basınca nelere bakacağını görürsün.
7. Simülatörde **Clear all** düğmesine bas ve çıkan soruyu onayla. Cihaz panelde kendiliğinden
   düzelir.

Kapatıp verileri silmek için: `docker compose down -v`. İndirilen imajlar kalır, onlar da silinsin
istersen sonuna `--rmi all` ekle.

3. adımdan sonrası Linux'ta ve Windows 11'de (Docker Desktop) denendi. [Giriş ekranı](#giriş) ve
[ortak sebep](#ortak-sebep) yalnızca Linux'ta denendi.

## Ekranda ne var?

- **Üstte** ışık kulesi ve tek cümlelik özet: kırmızı erişilemeyen, sarı ilk kontrolleri
  başarısız olan, yavaş ya da değeri okunamayan, yeşil çalışan.
- **Solda** cihazlar. Sorunlular hep üstte durur. Üçten çok cihaz varsa arama ve süzme açılır.
  En az üç cihazın [sebebi ortaksa](#ortak-sebep) hepsi tek satırda toplanır, **Cihazları göster**
  deyince açılır. Panel açıkken kopan cihaz en üste çıkar, koptuğu saat yazar.
- **Sağda** seçili cihaz. NetWatch'tan cihaza giden kablo hangi adımda kopuksa sorun oradadır.
  Kopuk uçtan inen çizgi sebebi ve bakılacak yerleri gösterir.
- **Değerler:** cihazın modeli varsa gerilim, sıcaklık gibi değerleri her kontrolde kendiliğinden
  okunur ve burada yazar.
- **Cihaz modelleri** listenin altındadır. Hangi değerin nereden okunacağı orada yazılır.
- Telefonda önce liste görünür, cihaza basınca kendi ekranı açılır.
- **Sunucuya ulaşılamazsa** eski durumlar doğru gibi durmaz: ışıklar söner, renkler gider, son bilginin
  saati yazar. Bağlantı gelince kendiliğinden düzelir.
- **Cihaz eklerken** deneme sonucu kutuların hemen altında çıkar, önce bakılacak kutu işaretlenir.
  Yanlışlıkla kapanan form yarım kaldığı yerden açılır.
- **Sesli uyarı** hoparlör düğmesiyle açılır, başta kapalıdır. Cihaz **Erişilemiyor** olunca iki kısa
  nota iner, düzelince çıkar. Ortak sebebi görünen bir arızaya sonradan katılan cihaz için yeniden
  çalmaz. Tarayıcılar sese ancak sayfaya bir kez tıklayınca izin verir.

## Teşhis nasıl ilerler?

```mermaid
flowchart LR
    A["1. Ağ<br/>IP adresine ulaşılıyor mu?"] --> B["2. Port<br/>bağlantı kuruluyor mu?"]
    B --> C["3. Protokol<br/>Modbus ya da SNMP cevabı geliyor mu?"]
    C --> D["4. Değer okuma<br/>istenen değer okunuyor mu?"]
```

İlk hatada durur, sonraki adımlara bakmaz. Bütün adımlara kendiliğinden, düzenli bakılır. Modeli
seçilmemiş cihazda ne okunacağı bilinmez, 4. adım atlanır. SNMP'de 2. ve 3. adım birliktedir, çünkü
UDP'de bağlantı kurulmaz.

| Takılan adım | Panel ne der? | Büyük ihtimalle |
|---|---|---|
| Ağ | Bu adda bir makine bulunamadı | Ad yanlış yazılmış |
| Ağ | Cihaza ulaşılamıyor / Cihazdan hiç cevap yok | IP yanlış, cihaz kapalı ya da ağ erişimi yok |
| Port | Ağ tamam ama port kapalı | Port yanlış, cihazda protokol kapalı ya da IP başka bir cihazın |
| Port | Ağ tamam ama port cevap vermiyor / engelleniyor | Güvenlik duvarı |
| Modbus | Port açık ama Modbus cevap vermiyor | Slave ID yanlış ya da cihaz RTU over TCP kullanıyor |
| Modbus | Cihaz bağlantıyı kapattı | Cihaz bu bilgisayarı kabul etmiyor |
| Modbus | Cevap geldi ama Modbus değil | O portta başka bir servis var |
| Modbus | Gelen cevap soruya uymuyor | Cevapta başka bir Slave ID yazıyor |
| Modbus | Ağ geçidi açık, arkasındaki cihaz cevap vermiyor | Slave ID yanlış ya da hat kopuk (hata kodu 10, 11) |
| Modbus | Cihaz kendi arızasını bildiriyor | Sorun cihazın içinde (hata kodu 4) |
| SNMP | Ağ tamam ama SNMP cevap vermiyor | Community, SNMP sürümü ya da port yanlış, SNMP kapalı ya da güvenlik duvarı |

Test her zaman sebebi kanıtlamaz. Cevap gelmemesi güvenlik duvarını kesin göstermez, bu yüzden
panel "büyük ihtimalle" der ve bakılacak yerleri sıralar. "Ağ tamam" yalnızca bu adresten cevap
geldiğini söyler, cevap veren başka bir cihaz da olabilir.

Cihaz şimdiki ayarıyla daha önce cevap verdiyse panel ayarı suçlamaz, cihazda ya da ağda ne
değiştiğini sorar.

### Ortak sebep

Bir switch durunca arkasındaki bütün cihazlar susar. Panel aynı sıralarda susan en az üç cihazı bir
araya toplar ve tek muhtemel sebep söyler. Sebep listedeki ortak satırda, bakılacak yerler cihazın
sayfasında yazar.

| Ne oldu? | Büyük ihtimalle |
|---|---|
| Hiçbir cihazdan cevap gelmiyor | NetWatch ile cihazların ağı arasındaki bağlantı koptu |
| Bir ağdan (10.20.3.x) hiç cevap gelmiyor | O ağa giden bağlantı koptu |
| Ağın bir kısmı sustu, öbürleri cevap veriyor | Susanların bağlı olduğu switch durdu |
| Bir ağdaki cihazlar hiç cevap vermedi | NetWatch'ın bilgisayarı o ağa ulaşamıyor |
| Ping var ama aynı port sustu | Güvenlik duvarı. SNMP'de izin ya da community değişti |
| Aynı port bağlantıyı reddediyor | Bu cihazlarda portu dinleyen servis çalışmıyor |
| Cihazlar bağlantıyı cevap vermeden kapatıyor | NetWatch'ın adresini artık kabul etmiyorlar |
| Cihazların adı bulunamıyor | Ad sunucusu (DNS) bu adları artık bulamıyor |
| Aynı adresteki cihazların hiçbirinden cevap yok | Sorun o adresteki ağ geçidinde |
| Ağ geçidi açık, arkasındakiler birlikte sustu | Geçidin arkasındaki hatta (RS-485) kopukluk var |

- "Aynı sıralarda" ne demek? Her cihaz son cevabı ile ilk hatası arasında bir anda susmuştur. Bu
  aralıkları çakışanlar birlikte susmuş sayılır.
- Daha önce susan ya da hiç cevap vermemiş cihaz birlikte susanlara katılmaz, onun sebebi ayrıdır.
  Hiç cevap vermemiş ağda zamana bakılmaz.
- Aynı yerdeki başka cihazlar cevap vermeye devam ediyorsa en az üç ayrı adres (ağ geçidinin
  arkasında üç ayrı Slave ID) ve 20 dakikadan kısa aralıklar istenir.
- Aynı adres ve portta aynı hatayı veren en az üç cihaz, ayrı zamanlarda sussa da tek satırda
  toplanır. Ortak sebep belli değilse satırda yalnızca hata yazar, her cihazın kendi teşhisi
  geçerlidir.
- Cihazın kendi teşhisi kaybolmaz, sayfasında **Sorun yalnız bu cihazdaysa** deyince açılır.
- Bütün ağ susmuşsa onarımdan sonra cihazlar tek tek döner. O sırada panel sebep yerine kaçının
  ağda göründüğünü yazar.

### Cihaz modeli ve otomatik okuma

Okunacak register'lar ve OID'ler her cihaz modelinde farklıdır. Bu yüzden bir kez modele yazılır,
aynı modeldeki bütün cihazlar onu kullanır.

| Ne farklı olabilir? | Nerede durur? |
|---|---|
| Okunacak register ya da OID, register sırası, birimi, çarpanı, eklemesi | Modelde |
| IP, port, Slave ID, SNMP sürümü (v1 ya da v2c), community | Cihazda |

1. Listenin altındaki **Cihaz modelleri**'ni aç, **Model ekle**'ye bas, değerleri yaz.
2. Cihazı eklerken ya da düzenlerken modelini seç.

Sonrası kendiliğinden olur: cihaz her kontrol edildiğinde değerleri de okunur.

![Değerler: enerji analizörünün gerilimi, akımı, gücü, frekansı ve tüketimi hattın altında yazıyor](docs/degerler.png)

- **Çarpan ve ekle:** sonuç = gelen × çarpan + ekle. Cihaz 722 yollar, çarpan 0,1 ve ekle -50 ise panel
  22,2 yazar. Çarpan boşsa 1, ekle boşsa 0 sayılır.
- **Register sırası:** 32 bitlik sayı iki register'a yazılır, sırası cihazdan cihaza değişir. A en büyük
  bayttır. Seçilmezse ABCD'dir, tek register'lık değerlerde sorulmaz.

  | Sıra | 230,5 (FLOAT32) cihazdan nasıl gelir? |
  |---|---|
  | ABCD | `4366 8000` |
  | CDAB | `8000 4366` |
  | BADC | `6643 0080` |
  | DCBA | `0080 6643` |

- Bir değer okunamazsa cihaz **Değer okunamıyor** bölümüne geçer, sebebi yanında yazar. Bu bir alarm
  değildir, cihaz çalışıyordur.
- Cihaz susarsa son okunan değerler zamanıyla birlikte kalır.
- Modeldeki bir adresi düzeltince o modeldeki cihazlar hemen yeniden okunur.
- Modbus'ta bütün değerler tek bağlantıdan okunur. Art arda iki soru cevapsız kalırsa ya da okuma 30
  saniyeyi geçerse kalanlar sorulmaz.
- Aynı adres ve porttaki cihazlar aynı anda sorulabilir. Hat meşgul diye geri çevrilen ya da
  bekletilen soru, hat boşalınca bir kez daha sorulur.
- SNMP v1 64 bitlik sayaçları okuyamaz. Cihaz destekliyorsa v2c seç ya da 32 bitlik OID'yi yaz.

### Okuma testi

Bir adresi modele yazmadan önce denemek içindir. Modbus ya da SNMP cihazını seç. **Okuma testi**
modeli olan cihazda son kontrollerin altında, modeli olmayanda teşhisin yanında durur. Telefonda
teşhisin altındadır.

- **Modbus:** Slave ID, register tipi (holding, input, coil, discrete), register adresi, veri tipi ve
  32 bitlik sayılarda register sırası.
- **SNMP v1 ve v2c:** OID.
- **İkisinde de:** istersen çarpan ve ekle. Hesap modeldekiyle aynıdır, cihazdan gelen sayı da altında yazar.

Önce erişime bakılır, tamamsa değer okunur. Değer, cevap süresi ve cihazdan gelen ham register'lar
görünür. Okunamazsa sebep ve bakılacak yerler yazar:

| Panel ne der? | Büyük ihtimalle |
|---|---|
| Cihazda bu register yok | Register adresi, register tipi ya da veri tipi yanlış (hata kodu 2) |
| Cihaz bu register tipini desteklemiyor | Tip yanlış (hata kodu 1) |
| Cihaz soruyu kabul etmedi | Bu adresten bu kadar register okunmuyor (hata kodu 3) |
| Cihaz şu an meşgul | Biraz sonra tekrar dene (hata kodu 5, 6) |
| Cihazda bu OID yok | OID yanlış ya da eksik |
| Cihaz bu soruya cevap vermedi | Adres yanlış ya da cihaz o an meşgul |

- Register adresi 0'dan başlar. Belgede 40001 yazıyorsa Holding register, adres 0'dır.
- Register sırası yanlışsa hata çıkmaz ama sayı saçma görünür. O zaman önce CDAB'yi dene. Ham değer
  cihazdan geldiği sırayla gösterilir.
- Yalnızca okuma komutları gönderilir, cihaza bir şey yazılmaz.
- Testte okunan değer kendiliğinden kaydedilmez. Cihazın modeli yoksa **Bunu her kontrolde oku**
  düğmesi, okunan adresle dolu bir model açar. Kaydedince değer her kontrolde okunur.
- Kontrolü başarısız olan cihaz testte başka bir Slave ID ile cevap verirse o ayarın düğmesi çıkar,
  örneğin **Slave ID'yi 17 yap**. Ayar ancak ona basınca değişir.

![Okuma testi: enerji analizöründen okunan gerilim hem sonuçta hem hattın üstünde yazıyor](docs/okuma.png)

### Doğru ayarı bulma

Modbus cihazı port ya da Modbus adımında takılırsa, ya da hiç cevap vermezse teşhisin altında
**Doğru ayarı ara** düğmesi çıkar. Cihaz kendi arızasını bildiriyorsa çıkmaz. Basınca yalnızca o
cihazda, soruları tek tek ve ara vererek dener:

1. Kayıtlı Slave ID ile önce kayıtlı port, sonra yaygın portlar: 502, 1502, 6607, 5020, 503.
2. Port açık ama cevap yoksa o portta yaygın Slave ID'ler: 1-10, 71, 100, 126, 200, 247, 0 ve 255.
3. Bir ayar cevap verince kayıtlı ayar bir kez daha sorulur. Cihaz yalnızca kısa süre susmuşsa
   doğru ayar böylece değiştirilmez.

- Cevap veren her ayar bir düğme olur, örneğin **Portu 502 yap**. Ayar ancak ona basınca değişir.
- Cevap gelmesi doğru cihaz olduğunu kanıtlamaz. Ağ geçidinin arkasında başka cihazlar da olabilir.
  Ayarı kullanan başka bir kayıt varsa adı yazar, yine de cihazın etiketine bak.
- Yalnızca okuma komutu gönderilir. Aynı porttaki öbür kontroller sırasını bekler. **Durdur** aramayı
  keser, sayfadan çıkmak da.
- SNMP'de arama yoktur: community bir paroladır, tahmin edilmez.
- RTU over TCP ve şifreli Modbus (802) denenmez, NetWatch onları konuşmaz.

### Giriş

Panel ve API yalnızca giriş yapana açıktır. Hazır bir şifre yoktur: paneli ilk açan kullanıcı adını ve
şifresini kendisi belirler, o ekran bir daha çıkmaz.

- **Eski kurulum:** yeni sürüme geçince cihazların kalır, panel ilk açılışta kullanıcı oluşturmanı ister.
  Açık kalmış eski sekmeyi yenile.
- **Oturum:** panel açık durdukça sürer, 8 saat kullanılmazsa biter. NetWatch yeniden başlarsa da yeniden
  giriş istenir. Cihazların kontrolü giriş yapılmasa da sürer.
- **Çıkış:** sağ üstteki kapı düğmesi. Yalnızca o tarayıcıdaki oturumu kapatır.
- **Yanlış şifre:** art arda 5 yanlıştan sonra giriş 30 saniye kapanır.
- **Şifre saklanmaz:** veritabanında bcrypt özeti durur, ondan şifre geri okunamaz.
- **Şifreni unutursan** ya da değiştirmek istersen kurulum klasöründe şu iki komutu çalıştır. Cihazların
  kalır, panel yeniden kullanıcı oluşturmanı ister.

  ```
  docker compose exec db psql -U netwatch -c "delete from account"
  docker compose restart app
  ```

### Community nasıl saklanır?

SNMP community'si bir paroladır. Yazdıktan sonra panelde ve API'de bir daha görünmez, veritabanında
şifreli durur (AES-256-GCM).

- Cihazı düzenlerken community kutusunu boş bırakırsan kayıtlı olan kalır. Değiştirmek için yenisini yaz.
- Adres ya da port değişirse community yeniden sorulur. Yoksa cihazın adresini kendi bilgisayarı yapan
  biri, gelen sorudan parolayı okurdu.
- Şifreyi açan anahtar ilk açılışta kendiliğinden oluşur ve veritabanından ayrı durur: Docker'da `key`
  biriminde, Docker'sız kurulumda kullanıcı klasöründeki `.netwatch/community.key` dosyasında.
  `NETWATCH_KEY_FILE` ile yeri değişir. Veritabanını yedekliyorsan bu dosyayı da ayrı bir yere yedekle.
- Anahtar kaybolursa SNMP cihazlarında "Kayıtlı community açılamadı" yazar, community'lerini yeniden
  yazman yeter. Öbür cihazlar etkilenmez.
- Eski sürümün açık yazdığı community'ler yeni sürüm ilk açılınca kendiliğinden şifrelenir. Ondan
  sonra eski sürüme dönersen SNMP cihazlarının community'sini yeniden yazman gerekir.

### Ne zaman "Erişilemiyor" der?

Bir hata hemen alarm değildir. Durum, arka arkaya 3 hatadan sonra **Erişilemiyor** olur, araya giren
tek başarılı kontrol sayacı sıfırlar. Kontrol aralığı 30 saniyeyse kesinti yaklaşık 60 ile 100 saniye
arasında fark edilir. Yeni eklenen ya da ayarı değişen cihazda o ana kadar **Kontrol başarısız**
görünür.

## Nasıl çalışır?

```mermaid
flowchart LR
    T["Tarayıcı<br/>Vue"] <-->|HTTP| A["Spring Boot"]
    A <--> V[("PostgreSQL")]
    A -->|"ping, TCP"| C["Cihazlar"]
    A -->|"j2mod"| M["Modbus TCP cihazları"]
    A -->|"SNMP4J"| S["SNMP v1 ve v2c cihazları"]
```

| Klasör | İçinde ne var? |
|---|---|
| `backend/.../account` | Giriş, çıkış ve hangi adresin açık olduğu (`SecurityConfig`) |
| `backend/.../check` | Her protokolün kontrolü. Yeni protokol eklemek için `Checker` yazılır |
| `backend/.../device` | Cihaz ve model kaydı, alarm kuralları, API |
| `backend/.../monitor` | Zamanı gelen cihazları kontrol eden döngü |
| `backend/.../read` | Modbus register'ı ve SNMP OID'si okur |
| `frontend/src` | Panel. Sebeplerin sözleri `diagnosis.ts` ve `reading.ts`, ortak sebep `common.ts`, model kuralları `models.ts`, ayar arama sırası `search.ts`, kablonun çizimi `cable.ts` içinde |
| `simulators` | İki simülatörün ayarı |

| Tablo | İçinde ne var? |
|---|---|
| `device` | Cihazın adresi, protokolü, SNMP sürümü, şifreli community'si, modeli, son durumu, son cevap verdiği an, son kopmanın ilk hatası ve son okunan değerleri |
| `device_model` | Modelin adı ve türü (Modbus ya da SNMP) |
| `model_point` | Modelin okunacak değerleri: ad, birim, çarpan, ekleme, register ve sırası ya da OID |
| `check_result` | Son 30 günün kontrol sonuçları |
| `account` | Panelin tek kullanıcısı: adı ve şifresinin bcrypt özeti |

Java 17, Spring Boot 3.5, Maven, Spring Data JPA, Spring Security, Vue 3, Vite 4, PrimeVue 3, Pinia, axios,
j2mod 3.0.0, SNMP4J. Tabloları Flyway kurar.

## Simülatörler

| | Modbus | SNMP |
|---|---|---|
| Araç | [SME ModbusSim](https://smartedge-tech-dev.github.io/sme-modbus-sim/) 0.6.1 | [SNMP Simulator](https://github.com/lextudio/snmpsim) 1.3.0 |
| Arıza | Ekranından: susma, gecikme, hata kodu, kopma, yanlış cevap | Ekranı yok. Community değiştirilerek ya da durdurularak denenir |
| Docker'sız Windows | Sitesinde `.exe` var | Python kurulu olmalı: `pip install snmpsim cryptography` |

- Modbus simülatöründe üç cihaz vardır. Slave ID 3, 1 ile aynı analizördür ama 32 bitlik sayıları CDAB
  sırasıyla yollar: register sırasını onunla dene.
- `etingof/snmpsim` 2019'da kaldı. Aynı aracı [lextudio](https://github.com/lextudio/snmpsim)
  sürdürüyor, `pip` ile gelen odur.
- `cryptography` kurulmazsa SNMP Simulator açılışta kapanıyor.
- Simülatörü Docker'sız açarsan panelde adres olarak `host.docker.internal` yaz.

## Neler denendi?

25, 29 ve 31 Aralık 2026, 2 Ocak 2027, Linux:

- 262 Java testi, 98 arayüz kuralı testi, 170 tarayıcı testi. Hepsi geçiyor.
- ModbusSim'de 10 arıza ayarı ve cihaz eklerken yapılabilecek 8 yanlış ayar (yanlış IP, port,
  Slave ID, community, protokol) tek tek denendi, hepsinde takılan adım doğru çıktı.
- Simülatörlerin önüne gerçek bir güvenlik duvarı (iptables) konup 7 kural elle denendi. Sessizce
  atılan paketler "port cevap vermiyor", geri çevrilenler "port engelleniyor" ya da "port kapalı"
  diye göründü. "Port kapalı" deyince güvenlik duvarı da olabilir, dışarıdan ayrılmaz.
- Modbus simülatörü tamamen durduruldu, sonra açıldı. Cihazlar kendiliğinden düzeldi.
- SNMP v1 ve v2c aynı simülatörle denendi, o ikisine de cevap veriyor.
- Dört register sırasının her biri testte, CDAB ayrıca simülatörde denendi: yanlış sırada saçma sayı,
  doğru sırada gerilim göründü. Okuma testi ve düzenli okuma aynı sonucu verdi.
- Community gizleme testlerde ve SNMP simülatöründe denendi: kayıtlı community hiçbir API cevabında,
  veritabanında ve uygulama kaydında açık çıkmadı, ona dokunmadan düzenlenen cihaz çalışmaya devam etti.
- Giriş: kodda tanımlı bütün istekler giriş yapmadan denendi, hepsi geri çevrildi. Cihaz kayıtlı, çalışan
  ilk sürüm yeni sürüme yükseltildi: cihazlar yerinde kaldı ve çalıştı. Şifre sıfırlama komutları da
  denendi.
- Ayar arama kuralları 190 bin rastgele sahte cihazda denendi: hep bitti, çalışan yaygın ayarı
  kaçırmadı, kayıtlı ayar cevap verince hiçbir şey önermedi.

**Denenmedi:** gerçek Modbus ya da SNMP cihazı, Docker'sız Windows kurulumu, çok sayıda cihaz.

## Bilinen sınırlar

- Panel HTTP'dir, ağda şifreyi açık yollar. Bu yüzden yalnızca aynı bilgisayardan açılır. Ağa açacaksan
  önüne HTTPS koy.
- Giriş, paneli ve API'yi korur. NetWatch'ın çalıştığı bilgisayara giren, veritabanına doğrudan bağlanıp
  kullanıcıyı silebilir.
- Tek kullanıcı vardır, yetki ayrımı yoktur.
- Community şifreli saklanır ama SNMP v1 ve v2c onu ağda açık yollar. Ağı dinleyen okuyabilir.
- NetWatch'ın çalıştığı bilgisayara giren, anahtarı da veritabanını da alıp community'leri açabilir.
- Değerlerin yalnızca sonuncusu saklanır. Geçmişi ve grafiği yok, değere göre alarm da yok.
- SNMP v3 yok.
- Ortak sebep IPv4 adresinin ilk üç sayısını ağ sayar, gerçek ağ daha küçük ya da daha büyük
  olabilir. Kontrol aralığı 20 dakikadan uzun cihazın ne zaman sustuğu bilinmez, o yalnızca bütün ağ
  susunca gruba girer. Bir ağda iki ayrı arıza varsa yalnızca kalabalık olanı toplanır.
- Docker Desktop bazı ağ hatalarını kendi çevirir. Windows'ta sebep burada yazandan farklı
  çıkabilir, örneğin "port kapalı" yerine "cevap yok".
- Java uygulaması Docker'sız, doğrudan Windows'ta çalışırsa kapalı port ancak 2 saniyede anlaşılır.
  "Bekleme süresi" 2000 ms ya da daha azsa "port kapalı" yerine "port cevap vermiyor" yazar.
- Vite 4'ün geliştirme sunucusunda bilinen güvenlik açıkları var, düzeltmesi yalnızca yeni ana
  sürümlerde. `npm run dev` çalışırken ağa açma. Derlenen panel etkilenmez.

## Sırada ne var?

1. **Hazır cevap:** teşhisten kopyalanabilir kısa metin üretir.
2. **Ne değişti:** son çalıştığı an ile ilk hatayı yan yana gösterir.
3. **Telegram mesajı:** cihaz kopunca ve düzelince Telegram'dan haber verir.

Daha sonra: birden çok kullanıcı ve yetkiler, alarm listesi, grafikler.

## Geliştirme

Java 17, Maven ve Node.js 22 (22.18 ya da üstü) gerekir. Docker açık olmalı, testler kendi
veritabanını onunla açar.

```
docker compose stop app
docker compose up -d db modbus-sim snmp-sim
```

İlk satır Docker'daki paneli durdurur, yoksa 8090 portu dolu olur.

```
cd backend
mvn spring-boot:run
```

```
cd frontend
npm install
npm run dev
```

Panel http://localhost:5173 adresinde açılır. Simülatörlerin adresi bu durumda `127.0.0.1` olur.
Docker'daki denemeden kalan örnek cihazlar Windows'ta **Erişilemiyor** görünür, adreslerini değiştir.
Docker'sız çalışan uygulamanın anahtarı ayrıdır, Docker'da kaydedilen community'leri açamaz.

PowerShell "running scripts is disabled" derse `npm` yerine `npm.cmd` yaz.

| Komut | Nerede? | Ne yapar? |
|---|---|---|
| `mvn test` | backend | Java testleri |
| `npm test` | frontend | Sebep ve durum kuralları |
| `npm run e2e` | frontend | Tarayıcı testleri. Docker kurulumu açık olmalı, ilk seferde önce `npx playwright install chromium` |

Tarayıcı testleri giriş yapar: `NETWATCH_TEST_PASSWORD` ortam değişkenine bir şifre yaz. Kullanıcı yoksa
`deneme` adıyla oluşturulur, varsa adını `NETWATCH_TEST_USER` ile ver.

Paneldeki cihaz görselleri ve uyarı sesi yapay zekâ ile üretildi. Proje, staj kapsamında yapay zekâ
(Claude) desteğiyle geliştirildi.
