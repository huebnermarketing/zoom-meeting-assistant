using System;
using System.IO;
using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace AudioCapture
{
    class Program
    {
        static int sampleRate = 16000;
        static int channels = 1;
        static bool running = true;

        static void Main(string[] args)
        {
            // Parse arguments
            for (int i = 0; i < args.Length; i++)
            {
                switch (args[i])
                {
                    case "--samplerate":
                        if (i + 1 < args.Length) sampleRate = int.Parse(args[++i]);
                        break;
                    case "--channels":
                        if (i + 1 < args.Length) channels = int.Parse(args[++i]);
                        break;
                }
            }

            Console.CancelKeyPress += (sender, e) =>
            {
                e.Cancel = true;
                running = false;
            };

            Console.Error.WriteLine($"Starting WASAPI loopback capture: {sampleRate}Hz, {channels}ch");

            try
            {
                using var capture = new WasapiLoopbackCapture();
                var sourceFormat = capture.WaveFormat;
                var targetFormat = new WaveFormat(sampleRate, 16, channels);

                using var stdout = Console.OpenStandardOutput();

                capture.DataAvailable += (sender, e) =>
                {
                    if (!running || e.BytesRecorded == 0) return;

                    try
                    {
                        // Convert float samples to target format
                        using var sourceStream = new RawSourceWaveStream(
                            new MemoryStream(e.Buffer, 0, e.BytesRecorded),
                            sourceFormat);
                        using var resampler = new MediaFoundationResampler(sourceStream, targetFormat);
                        resampler.ResamplerQuality = 60;

                        byte[] buffer = new byte[4096];
                        int bytesRead;
                        while ((bytesRead = resampler.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            stdout.Write(buffer, 0, bytesRead);
                            stdout.Flush();
                        }
                    }
                    catch (Exception ex)
                    {
                        Console.Error.WriteLine($"Resample error: {ex.Message}");
                    }
                };

                capture.RecordingStopped += (sender, e) =>
                {
                    running = false;
                    if (e.Exception != null)
                    {
                        Console.Error.WriteLine($"Recording stopped with error: {e.Exception.Message}");
                    }
                };

                capture.StartRecording();
                Console.Error.WriteLine("Recording started. Press Ctrl+C to stop.");

                while (running)
                {
                    System.Threading.Thread.Sleep(100);
                }

                capture.StopRecording();
                Console.Error.WriteLine("Recording stopped.");
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine($"Fatal error: {ex.Message}");
                Environment.Exit(1);
            }
        }
    }
}
