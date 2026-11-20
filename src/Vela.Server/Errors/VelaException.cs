namespace Vela.Server.Errors;

public sealed class VelaException : Exception
{
    public int StatusCode { get; }
    public string ErrorCode { get; }

    public VelaException(int statusCode, string errorCode, string message, Exception? innerException = null)
        : base(message, innerException)
    {
        StatusCode = statusCode;
        ErrorCode = errorCode;
    }
}
