<?php
/**
 * Terms of use (public): the rules people accept when they sign in or make an account (app/layout.php, auth_end()).
 * Keep them true to what the app does, and keep the English and the Indonesian text saying the same thing.
 */
require __DIR__ . '/app/bootstrap.php';

$privacy = url('privacy.php');
auth_start(t('Terms of use'), ['wide' => true]);
?>
        <div>
            <h1 class="auth__title"><?= te('Terms of use') ?></h1>
            <p class="auth__sub"><?= te('Last updated {date}', ['date' => '28 ' . month_name(12) . ' 2026']) ?></p>
        </div>

<?php if (lang() === 'id'): ?>
        <div class="legal">
            <p>Ini aturan memakai Finlora, aplikasi keuangan pribadi yang dibuat sebagai proyek mahasiswa. Dengan membuat akun
                atau masuk, kamu menyetujuinya. Kalau tidak setuju, jangan gunakan Finlora.</p>

            <h2>Apa itu Finlora</h2>
            <p>Finlora adalah buku catatan untuk uangmu: kamu yang mencatat, Finlora yang menghitung. Finlora bukan bank, tidak
                menyimpan uangmu, dan tidak bisa membayar atau memindahkan uang sungguhan. Memakainya gratis.</p>

            <h2>Angka di Finlora</h2>
            <p>Saldo, grafik, dan perkiraan dihitung dari yang kamu catat, jadi bisa keliru kalau ada yang salah ketik atau
                belum dicatat. Kurs mata uang dan kripto diambil dari layanan lain dan bisa terlambat atau sedikit berbeda.
                Semua itu bukan nasihat keuangan, investasi, atau pajak.</p>

            <h2>Akunmu</h2>
            <ul>
                <li>Pakai alamat email milikmu sendiri, dan jangan berikan kata sandimu kepada siapa pun.</li>
                <li>Kamu bertanggung jawab atas yang dilakukan lewat akunmu. Keluar dari akun kalau perangkatnya juga dipakai
                    orang lain.</li>
                <li>Kalau kamu merasa ada orang lain yang masuk, ganti kata sandi di <em>Pengaturan → Keamanan</em>. Semua
                    perangkat lain langsung keluar.</li>
                <li>Kalau kamu belum dewasa, minta izin orang tua atau wali dulu.</li>
            </ul>

            <h2>Catatanmu</h2>
            <p>Yang kamu catat tetap milikmu. Finlora menyimpannya hanya supaya aplikasinya bisa bekerja untukmu. Apa saja yang
                disimpan dan di mana tertulis di <a href="<?= $privacy ?>">Kebijakan privasi</a>.</p>

            <h2>Aplikasi AI</h2>
            <p>Kalau kamu menyambungkan aplikasi AI, aplikasi itu bisa membaca dan mencatat di Finlora atas namamu. AI bisa
                keliru, jadi periksa yang dicatatnya. Kamu bisa memutusnya kapan saja di <em>Pengaturan → AI</em>.</p>

            <h2>Yang tidak boleh</h2>
            <ul>
                <li>Mencoba masuk ke akun atau data orang lain.</li>
                <li>Mengganggu Finlora, misalnya membanjirinya dengan permintaan atau mengakali pengamanannya.</li>
                <li>Memakai Finlora untuk hal yang melanggar hukum.</li>
            </ul>
            <p>Akun yang melanggar aturan ini bisa ditutup.</p>

            <h2>Tanpa jaminan</h2>
            <p>Finlora disediakan apa adanya. Aplikasinya bisa lambat, mati sementara, berubah, atau dihentikan. Jangan jadikan
                Finlora satu-satunya catatan untuk hal penting seperti pajak atau usaha. Sejauh diizinkan hukum, pembuat Finlora
                tidak bertanggung jawab atas kerugian karena memakai Finlora, karena angkanya keliru, atau karena Finlora tidak
                bisa dibuka.</p>

            <h2>Berhenti memakai Finlora</h2>
            <p>Kamu bebas berhenti kapan saja. <strong>Hapus akun Finlora</strong> di <em>Pengaturan → Keamanan</em> langsung
                menghapus akunmu beserta semua isinya, dan itu tidak bisa dibatalkan.</p>

            <h2>Perubahan</h2>
            <p>Kalau ketentuan ini berubah, versi barunya ada di halaman ini beserta tanggalnya. Kalau kamu tetap memakai Finlora
                setelah itu, berarti kamu menyetujui yang baru. Untuk ketentuan ini berlaku hukum Indonesia.</p>

            <h2>Pertanyaan</h2>
            <p>Kirim email ke alamat dukungan yang tertera untuk Finlora di layar masuk Google.</p>
        </div>
<?php else: ?>
        <div class="legal">
            <p>These are the rules for using Finlora, a personal finance app made as a student project. By making an account or
                signing in, you agree to them. If you don't agree, please don't use Finlora.</p>

            <h2>What Finlora is</h2>
            <p>Finlora is a notebook for your money: you write things down, and Finlora does the maths. It is not a bank, it
                doesn't hold your money, and it can't pay or move real money. Using it is free.</p>

            <h2>The figures in Finlora</h2>
            <p>Balances, charts and forecasts are calculated from what you record, so they can be wrong if something is mistyped
                or missing. Exchange rates for currencies and crypto come from other services and can be late or slightly
                off. None of it is financial, investment or tax advice.</p>

            <h2>Your account</h2>
            <ul>
                <li>Use an email address of your own, and don't give your password to anyone.</li>
                <li>You are responsible for what is done through your account. Sign out if other people use the same
                    device.</li>
                <li>If you think someone else got in, change your password in <em>Settings → Security</em>. Every other device
                    is signed out straight away.</li>
                <li>If you are not an adult yet, ask a parent or guardian first.</li>
            </ul>

            <h2>What you record</h2>
            <p>What you record stays yours. Finlora stores it only so that the app can work for you. What is stored, and where,
                is in the <a href="<?= $privacy ?>">Privacy policy</a>.</p>

            <h2>AI apps</h2>
            <p>If you connect an AI app, it can read and record in Finlora on your behalf. AI can make mistakes, so check what it
                records. You can disconnect it any time in <em>Settings → AI</em>.</p>

            <h2>What is not allowed</h2>
            <ul>
                <li>Trying to get into other people's accounts or data.</li>
                <li>Disturbing Finlora, for example by flooding it with requests or getting around its security.</li>
                <li>Using Finlora for anything against the law.</li>
            </ul>
            <p>An account that breaks these rules can be closed.</p>

            <h2>No guarantees</h2>
            <p>Finlora is provided as it is. It can be slow, be offline for a while, change, or be discontinued. Don't make it
                your only record for important things such as taxes or a business. As far as the law allows, the makers of Finlora
                are not liable for losses that come from using it, from wrong figures, or from Finlora being unavailable.</p>

            <h2>Leaving Finlora</h2>
            <p>You can stop at any time. <strong>Delete account</strong> in <em>Settings → Security</em> removes your account and
                everything in it straight away, and that can't be undone.</p>

            <h2>Changes</h2>
            <p>If these terms change, the new version is on this page with its date. If you keep using Finlora after that, you
                agree to the new ones. Indonesian law applies to these terms.</p>

            <h2>Questions</h2>
            <p>Write to the support email shown for Finlora on Google's sign-in screen.</p>
        </div>
<?php endif; ?>

        <p class="auth__switch"><a class="fw-700" href="<?= url('index.php') ?>"><?= te('Back to Finlora') ?></a></p>
<?php auth_end(); ?>
